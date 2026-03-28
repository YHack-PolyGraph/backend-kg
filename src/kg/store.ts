import { randomUUID } from "node:crypto";
import type {
  KgArticle,
  CorrelatedEdge,
  EventLeg,
  EventLegLookupResult,
  IngestRunStatus,
  KgAssertion,
  KgEvent,
  KgMarket,
  MarketClassification,
  PrecedesEdge,
  PriceSnapshot,
  SearchMarketResult,
} from "./types.js";

type EventRecord = KgEvent & {
  marketIds: Set<string>;
  assertionIds: Set<string>;
};

type MarketRecord = KgMarket & {
  assertionIds: string[];
  precedes: Map<string, PrecedesEdge>;
  correlatedWith: Map<string, CorrelatedEdge>;
};

type CacheEntry<T> = {
  expiresAt: number;
  value: T;
};

function nowIso(): string {
  return new Date().toISOString();
}

function maxDate(left: string | null, right: string | null): string | null {
  if (!left) return right;
  if (!right) return left;
  return new Date(left).getTime() >= new Date(right).getTime() ? left : right;
}

function questionScore(query: string, market: MarketRecord, eventTitle: string | null): number {
  const lowerQuery = query.trim().toLowerCase();
  const tokens = lowerQuery.split(/\s+/).filter(Boolean);
  const haystack = `${market.question} ${market.slug ?? ""} ${eventTitle ?? ""}`.toLowerCase();

  let score = haystack.includes(lowerQuery) ? 5 : 0;
  for (const token of tokens) {
    if (haystack.includes(token)) score += 1;
  }
  return score;
}

export class KnowledgeGraphStore {
  private events = new Map<string, EventRecord>();
  private markets = new Map<string, MarketRecord>();
  private assertions = new Map<string, KgAssertion>();
  private priceHistory = new Map<string, PriceSnapshot[]>();
  private articles = new Map<string, KgArticle>();
  private cache = new Map<string, CacheEntry<unknown>>();
  private ingestStatus: IngestRunStatus = {
    lastRunAt: null,
    processed: 0,
    legsDetected: 0,
    eventsCreated: 0,
    errors: [],
  };

  upsertMarket(market: KgMarket, classification: MarketClassification): {
    createdEvent: boolean;
    createdMarket: boolean;
    detectedLeg: boolean;
  } {
    const existing = this.markets.get(market.id);
    const record: MarketRecord = {
      ...(existing ?? {
        assertionIds: [],
        precedes: new Map<string, PrecedesEdge>(),
        correlatedWith: new Map<string, CorrelatedEdge>(),
      }),
      ...market,
      isLeg: classification.isLeg,
      legOrder: classification.legOrder ?? null,
      eventId: classification.parentEvent?.id ?? existing?.eventId ?? null,
      outcomes: market.outcomes,
    };

    const assertionId = randomUUID();
    const assertion: KgAssertion = {
      id: assertionId,
      predicate: classification.isLeg ? "IS_LEG_OF" : "CORRELATED_WITH",
      confidence: classification.confidence,
      reasoning: classification.reasoning,
      source: classification.source,
      model: classification.model,
      createdAt: nowIso(),
    };
    this.assertions.set(assertionId, assertion);
    record.assertionIds = [...record.assertionIds, assertionId];

    let createdEvent = false;
    if (classification.isLeg && classification.parentEvent) {
      const current = this.events.get(classification.parentEvent.id);
      if (!current) {
        createdEvent = true;
      }
      const event: EventRecord = {
        id: classification.parentEvent.id,
        title: classification.parentEvent.title,
        category: classification.parentEvent.category,
        sport: classification.parentEvent.sport,
        deadline: maxDate(current?.deadline ?? null, market.resolutionDate),
        createdAt: current?.createdAt ?? nowIso(),
        updatedAt: nowIso(),
        marketIds: current?.marketIds ?? new Set<string>(),
        assertionIds: current?.assertionIds ?? new Set<string>(),
      };
      event.marketIds.add(market.id);
      event.assertionIds.add(assertionId);
      this.events.set(event.id, event);
    }

    record.precedes.clear();
    for (const marketId of classification.precedes) {
      record.precedes.set(marketId, {
        marketId,
        confidence: classification.confidence,
        assertedBy: assertionId,
      });
    }

    record.correlatedWith.clear();
    for (const relation of classification.correlatedWith) {
      record.correlatedWith.set(relation.marketId, {
        marketId: relation.marketId,
        estimatedRho: relation.estimatedRho,
        correlationType: relation.correlationType,
        confidence: classification.confidence,
        assertedBy: assertionId,
      });
    }

    this.markets.set(record.id, record);
    this.addSnapshot(record.id, {
      id: randomUUID(),
      price: record.price,
      volume: record.volume,
      liquidity: record.liquidity,
      timestamp: record.fetchedAt,
    });

    return {
      createdEvent,
      createdMarket: !existing,
      detectedLeg: classification.isLeg,
    };
  }

  updateMarketPrice(marketId: string, next: { price: number; volume: number; liquidity: number }): boolean {
    const market = this.markets.get(marketId);
    if (!market) return false;
    market.price = next.price;
    market.volume = next.volume;
    market.liquidity = next.liquidity;
    market.fetchedAt = nowIso();
    market.outcomes = market.outcomes.map((outcome) =>
      outcome.label === "YES"
        ? { ...outcome, impliedProb: next.price }
        : { ...outcome, impliedProb: Math.max(0, 1 - next.price) }
    );
    this.addSnapshot(marketId, {
      id: randomUUID(),
      price: next.price,
      volume: next.volume,
      liquidity: next.liquidity,
      timestamp: market.fetchedAt,
    });
    return true;
  }

  private addSnapshot(marketId: string, snapshot: PriceSnapshot) {
    const list = this.priceHistory.get(marketId) ?? [];
    list.push(snapshot);
    this.priceHistory.set(marketId, list.sort((left, right) => left.timestamp.localeCompare(right.timestamp)));
  }

  listMarkets(): KgMarket[] {
    return [...this.markets.values()].map((market) => ({ ...market }));
  }

  searchMarkets(query: string, limit = 10): SearchMarketResult[] {
    if (!query.trim()) return [];
    return [...this.markets.values()]
      .map((market) => ({
        market,
        eventTitle: market.eventId ? this.events.get(market.eventId)?.title ?? null : null,
        score: questionScore(query, market, market.eventId ? this.events.get(market.eventId)?.title ?? null : null),
      }))
      .filter((item) => item.score > 0)
      .sort((left, right) => right.score - left.score || right.market.volume - left.market.volume)
      .slice(0, limit)
      .map((item) => ({
        id: item.market.id,
        question: item.market.question,
        price: item.market.price,
        volume: item.market.volume,
        liquidity: item.market.liquidity,
        legOrder: item.market.legOrder,
        eventTitle: item.eventTitle,
      }));
  }

  getEvent(eventId: string): { id: string; title: string } | null {
    const event = this.events.get(eventId);
    if (!event) return null;
    return { id: event.id, title: event.title };
  }

  getEventByQuery(query: string): { id: string; title: string } | null {
    const lower = query.trim().toLowerCase();
    const direct = this.events.get(lower);
    if (direct) return { id: direct.id, title: direct.title };
    const tokens = lower.split(/\s+/).filter(Boolean);

    const ranked = [...this.events.values()]
      .map((event) => ({
        event,
        score:
          (event.id.includes(lower) || event.title.toLowerCase().includes(lower) ? 10 : 0) +
          tokens.reduce((sum, token) => {
            const haystack = `${event.id} ${event.title}`.toLowerCase();
            return sum + (haystack.includes(token) ? 1 : 0);
          }, 0),
      }))
      .sort((left, right) => right.score - left.score || left.event.title.localeCompare(right.event.title));

    const best = ranked.find((item) => item.score > 0)?.event ?? null;
    return best ? { id: best.id, title: best.title } : null;
  }

  getEventLegLookup(eventId: string): EventLegLookupResult | null {
    const event = this.events.get(eventId);
    if (!event) return null;

    const legs: EventLeg[] = [...event.marketIds]
      .map((id) => this.markets.get(id))
      .filter((market): market is MarketRecord => market != null && market.isLeg)
      .sort((left, right) => (left.legOrder ?? Number.MAX_SAFE_INTEGER) - (right.legOrder ?? Number.MAX_SAFE_INTEGER))
      .map((market) => ({
        id: market.id,
        question: market.question,
        price: market.price,
        volume: market.volume,
        liquidity: market.liquidity,
        legOrder: market.legOrder,
        correlatedWith: [...market.correlatedWith.keys()],
      }));

    const orders = legs.map((leg) => leg.legOrder).filter((order): order is number => order != null);
    const missing = orders.length === 0 ? [] : Array.from({ length: Math.max(...orders) }, (_, index) => index + 1).filter((order) => !orders.includes(order));

    return {
      event: { id: event.id, title: event.title },
      legs,
      missing_legs: missing,
      suggested_rho: this.getAverageRho(eventId),
    };
  }

  getAverageRho(eventId: string): number {
    const event = this.events.get(eventId);
    if (!event) return 0.3;
    const rhos: number[] = [];
    for (const marketId of event.marketIds) {
      const market = this.markets.get(marketId);
      if (!market) continue;
      for (const relation of market.correlatedWith.values()) {
        rhos.push(relation.estimatedRho);
      }
    }
    if (rhos.length === 0) return 0.3;
    return Number((rhos.reduce((sum, value) => sum + value, 0) / rhos.length).toFixed(3));
  }

  getMarketDetails(marketId: string) {
    const market = this.markets.get(marketId);
    if (!market) return null;
    const event = market.eventId ? this.events.get(market.eventId) ?? null : null;
    return {
      market: {
        id: market.id,
        question: market.question,
        price: market.price,
        volume: market.volume,
        liquidity: market.liquidity,
        status: market.status,
        legOrder: market.legOrder,
        isLeg: market.isLeg,
      },
      event: event ? { id: event.id, title: event.title } : null,
      outcomes: market.outcomes,
      assertions: market.assertionIds
        .map((id) => this.assertions.get(id))
        .filter((assertion): assertion is KgAssertion => assertion != null),
      precedes: [...market.precedes.values()].map((relation) => ({
        marketId: relation.marketId,
        confidence: relation.confidence,
      })),
      correlatedMarkets: [...market.correlatedWith.values()].map((relation) => ({
        marketId: relation.marketId,
        estimatedRho: relation.estimatedRho,
        correlationType: relation.correlationType,
        confidence: relation.confidence,
      })),
      priceHistory: this.getPriceHistory(marketId),
      relatedArticles: this.getMarketArticles(marketId),
    };
  }

  getPriceHistory(marketId: string): PriceSnapshot[] {
    return [...(this.priceHistory.get(marketId) ?? [])];
  }

  setIngestStatus(next: IngestRunStatus) {
    this.ingestStatus = next;
  }

  getIngestStatus(): IngestRunStatus {
    return { ...this.ingestStatus, errors: [...this.ingestStatus.errors] };
  }

  getCached<T>(key: string): T | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return null;
    }
    return entry.value as T;
  }

  setCached<T>(key: string, value: T, ttlSeconds: number) {
    this.cache.set(key, {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  upsertArticle(article: Omit<KgArticle, "eventIds" | "marketIds" | "createdAt">): KgArticle {
    const haystack = `${article.title} ${article.summary} ${article.content}`.toLowerCase();

    const eventIds = [...this.events.values()]
      .filter((event) => {
        const eventTokens = event.title.toLowerCase().split(/[^a-z0-9]+/).filter((token) => token.length > 2);
        return eventTokens.some((token) => haystack.includes(token));
      })
      .map((event) => event.id);

    const marketIds = [...this.markets.values()]
      .filter((market) => {
        const marketTokens = market.question.toLowerCase().split(/[^a-z0-9]+/).filter((token) => token.length > 2);
        return marketTokens.some((token) => haystack.includes(token));
      })
      .map((market) => market.id);

    const next: KgArticle = {
      ...article,
      eventIds,
      marketIds,
      createdAt: nowIso(),
    };
    this.articles.set(article.id, next);
    return next;
  }

  getArticle(articleId: string): KgArticle | null {
    return this.articles.get(articleId) ?? null;
  }

  getEventArticles(eventId: string): KgArticle[] {
    return [...this.articles.values()]
      .filter((article) => article.eventIds.includes(eventId))
      .sort((left, right) => (right.publishedAt ?? "").localeCompare(left.publishedAt ?? ""));
  }

  getMarketArticles(marketId: string): KgArticle[] {
    return [...this.articles.values()]
      .filter((article) => article.marketIds.includes(marketId))
      .sort((left, right) => (right.publishedAt ?? "").localeCompare(left.publishedAt ?? ""));
  }
}
