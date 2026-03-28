import { randomUUID } from "node:crypto";
import type { GammaMarket } from "../polymarket/gamma.js";
import type {
  EventCategory,
  KgEvent,
  KgMarket,
  KgOutcome,
  MarketClassification,
  RelatedMarket,
} from "./types.js";

type StageRule = {
  order: number;
  label: string;
  patterns: RegExp[];
};

const STAGE_RULES: StageRule[] = [
  {
    order: 1,
    label: "Win Round 1",
    patterns: [/round 1/i, /first round/i, /wild card/i, /round of 16/i],
  },
  {
    order: 2,
    label: "Win Round 2",
    patterns: [/round 2/i, /second round/i, /quarterfinal/i, /divisional/i],
  },
  {
    order: 3,
    label: "Win Conference Finals",
    patterns: [
      /conference finals/i,
      /western conference finals/i,
      /eastern conference finals/i,
      /semifinal/i,
      /semi-final/i,
      /championship game/i,
    ],
  },
  {
    order: 4,
    label: "Win Championship",
    patterns: [
      /championship/i,
      /title/i,
      /finals/i,
      /world series/i,
      /stanley cup/i,
      /super bowl/i,
    ],
  },
];

const STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "will",
  "to",
  "of",
  "for",
  "in",
  "on",
  "at",
  "and",
  "or",
  "be",
  "make",
  "reach",
  "win",
  "take",
  "capture",
  "their",
  "this",
  "that",
]);

const TEAM_SPORT_HINTS: Record<string, string> = {
  lakers: "NBA",
  celtics: "NBA",
  knicks: "NBA",
  warriors: "NBA",
  nuggets: "NBA",
  chiefs: "NFL",
  eagles: "NFL",
  bills: "NFL",
  yankees: "MLB",
  dodgers: "MLB",
  mets: "MLB",
  bruins: "NHL",
  rangers: "NHL",
};

function clampProbability(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function toNumber(value: string | number | undefined): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function inferCategory(raw: string | undefined): EventCategory {
  const value = (raw ?? "").trim().toLowerCase();
  if (value.includes("sport")) return "sports";
  if (value.includes("polit")) return "politics";
  if (value.includes("crypto")) return "crypto";
  if (value.includes("cult")) return "culture";
  return "other";
}

function parseOutcomePrices(raw: string | undefined): number[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => (typeof item === "number" ? item : Number(item)))
        .filter((item) => Number.isFinite(item));
    }
  } catch {
    return [];
  }
  return [];
}

function buildOutcomes(marketId: string, prices: number[]): KgOutcome[] {
  const yes = clampProbability(prices[0] ?? 0);
  const no = clampProbability(prices[1] ?? Math.max(0, 1 - yes));
  return [
    {
      id: `${marketId}:YES`,
      label: "YES",
      impliedProb: yes,
      resolvedAs: null,
    },
    {
      id: `${marketId}:NO`,
      label: "NO",
      impliedProb: no,
      resolvedAs: null,
    },
  ];
}

function inferStatus(market: GammaMarket): "open" | "resolved" | "cancelled" {
  if (market.closed === true && market.active === false) return "resolved";
  if (market.closed === true) return "resolved";
  return "open";
}

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

function titleCase(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

function extractEntityName(question: string): string | null {
  const explicit = question.match(
    /^(?:Will|Can|Could|Would|Do|Did|Is|Are)\s+(.+?)\s+(?:win|make|reach|capture|take|become|be)\b/i
  );
  if (explicit?.[1]) {
    return titleCase(explicit[1].replace(/^the\s+/i, "").trim());
  }

  const fallback = question.match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)\b/);
  return fallback?.[1] ?? null;
}

function detectStage(question: string): StageRule | null {
  for (const rule of STAGE_RULES) {
    if (rule.patterns.some((pattern) => pattern.test(question))) {
      return rule;
    }
  }
  return null;
}

function inferYear(market: Pick<KgMarket, "question" | "resolutionDate">): string {
  const fromQuestion = market.question.match(/\b(20\d{2})\b/);
  if (fromQuestion?.[1]) return fromQuestion[1];
  if (market.resolutionDate) return new Date(market.resolutionDate).getUTCFullYear().toString();
  return new Date().getUTCFullYear().toString();
}

function inferSport(entity: string | null, market: Pick<KgMarket, "question" | "slug" | "category">): string | null {
  const haystack = `${market.question} ${market.slug ?? ""}`.toLowerCase();
  if (haystack.includes("nba")) return "NBA";
  if (haystack.includes("nfl") || haystack.includes("super bowl")) return "NFL";
  if (haystack.includes("mlb") || haystack.includes("world series")) return "MLB";
  if (haystack.includes("nhl") || haystack.includes("stanley cup")) return "NHL";
  if (haystack.includes("western conference") || haystack.includes("eastern conference")) {
    return TEAM_SPORT_HINTS[entity?.toLowerCase() ?? ""] ?? (market.category === "sports" ? "NBA" : null);
  }
  return TEAM_SPORT_HINTS[entity?.toLowerCase() ?? ""] ?? null;
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/--+/g, "-");
}

export function normalizeGammaMarket(market: GammaMarket): KgMarket {
  const id =
    market.id != null
      ? String(market.id)
      : market.condition_id ?? market.slug ?? `pm-${randomUUID()}`;
  const question = market.question ?? market.title ?? "Untitled market";
  const rawCategory = market.category ?? null;
  const outcomePrices = parseOutcomePrices(market.outcomePrices);
  const price = clampProbability(outcomePrices[0] ?? 0);
  const volume = toNumber(market.volume24hr ?? market.volume);
  const liquidity = toNumber(market.liquidity);
  const resolutionDate = market.end_date_iso ?? market.endDate ?? null;

  return {
    id,
    question,
    description: market.description ?? "",
    slug: market.slug ?? null,
    category: inferCategory(market.category),
    rawCategory,
    price,
    volume,
    liquidity,
    status: inferStatus(market),
    resolvedAs: null,
    resolutionDate,
    isLeg: false,
    legOrder: null,
    fetchedAt: new Date().toISOString(),
    eventId: null,
    outcomes: buildOutcomes(id, outcomePrices),
  };
}

type RelatedContext = Pick<KgMarket, "id" | "question" | "slug" | "category" | "resolutionDate">;

function scoreRelatedness(target: RelatedContext, other: RelatedContext): number {
  if (target.id === other.id) return -1;
  const a = new Set(tokens(`${target.question} ${target.slug ?? ""}`));
  const b = new Set(tokens(`${other.question} ${other.slug ?? ""}`));
  let overlap = 0;
  for (const token of a) {
    if (b.has(token)) overlap += 1;
  }
  const base = overlap / Math.max(a.size, 1);
  return target.category === other.category ? base + 0.15 : base;
}

export function findRelatedMarkets(
  market: RelatedContext,
  pool: RelatedContext[],
  limit = 10
): RelatedContext[] {
  return pool
    .map((candidate) => ({ candidate, score: scoreRelatedness(market, candidate) }))
    .filter((item) => item.score > 0.15)
    .sort((left, right) => right.score - left.score)
    .slice(0, limit)
    .map((item) => item.candidate);
}

function buildParentEvent(
  market: KgMarket,
  entity: string,
  sport: string | null
): Pick<KgEvent, "id" | "title" | "category" | "sport"> {
  const year = inferYear(market);
  const title = sport
    ? `${entity} ${sport} Championship ${year}`
    : `${entity} Championship ${year}`;
  return {
    id: slugify(title),
    title,
    category: market.category,
    sport,
  };
}

export function classifyMarket(
  market: KgMarket,
  relatedMarkets: RelatedContext[]
): MarketClassification {
  const stage = detectStage(market.question);
  const entity = extractEntityName(market.question);
  const sport = inferSport(entity, market);
  const siblingStages = relatedMarkets
    .map((item) => ({
      marketId: item.id,
      stage: detectStage(item.question),
      entity: extractEntityName(item.question),
    }))
    .filter((item) => item.stage != null && entity != null && item.entity === entity);

  const isLeg = stage != null && entity != null;
  const parentEvent = isLeg && entity ? buildParentEvent(market, entity, sport) : null;

  const precedes = siblingStages
    .filter((item) => item.stage!.order > stage!.order)
    .sort((left, right) => left.stage!.order - right.stage!.order)
    .map((item) => item.marketId);

  const correlatedWith: RelatedMarket[] = siblingStages.map((item) => {
    const distance = Math.abs((item.stage?.order ?? 0) - (stage?.order ?? 0));
    const estimatedRho = Math.max(0.35, 0.75 - distance * 0.1);
    return {
      marketId: item.marketId,
      estimatedRho,
      correlationType: "sequential",
    };
  });

  const confidence = isLeg
    ? Math.min(0.95, 0.65 + siblingStages.length * 0.05 + (sport ? 0.1 : 0))
    : 0.35;

  const reasoning = isLeg
    ? `${market.question} looks like stage ${stage!.order} of a broader ${parentEvent!.title} ladder because it references a round-specific milestone and shares context with adjacent markets.`
    : `${market.question} does not clearly signal a sequential ladder stage, so it is treated as a standalone market.`;

  return {
    isLeg,
    parentEvent,
    legOrder: stage?.order ?? null,
    legLabel: stage?.label ?? null,
    precedes,
    correlatedWith,
    confidence,
    reasoning,
    source: "rule",
    model: "heuristic-leg-classifier-v1",
  };
}
