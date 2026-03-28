import type { GammaMarket } from "../polymarket/gamma.js";
import { classifyMarket, findRelatedMarkets, normalizeGammaMarket } from "./classify.js";
import { KnowledgeGraphStore } from "./store.js";

export type IngestSummary = {
  processed: number;
  legs_detected: number;
  events_created: number;
};

export function ingestGammaMarkets(store: KnowledgeGraphStore, rawMarkets: GammaMarket[]): IngestSummary {
  const normalized = rawMarkets.map(normalizeGammaMarket);
  const existing = store.listMarkets();

  let legsDetected = 0;
  let eventsCreated = 0;

  for (const market of normalized) {
    const related = findRelatedMarkets(
      market,
      [...normalized, ...existing].filter((candidate) => candidate.id !== market.id)
    );
    const classification = classifyMarket(market, related);
    const result = store.upsertMarket(market, classification);
    if (result.detectedLeg) legsDetected += 1;
    if (result.createdEvent) eventsCreated += 1;
  }

  const summary = {
    processed: normalized.length,
    legs_detected: legsDetected,
    events_created: eventsCreated,
  };

  store.setIngestStatus({
    lastRunAt: new Date().toISOString(),
    processed: summary.processed,
    legsDetected,
    eventsCreated,
    errors: [],
  });

  return summary;
}
