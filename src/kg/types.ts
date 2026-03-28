export type EventCategory = "sports" | "politics" | "crypto" | "culture" | "other";

export type MarketStatus = "open" | "resolved" | "cancelled";

export type OutcomeResolution = boolean | null;

export type CorrelationType = "sequential" | "thematic" | "opponent";

export type AssertionPredicate = "IS_LEG_OF" | "PRECEDES" | "CORRELATED_WITH";

export type KgEvent = {
  id: string;
  title: string;
  category: EventCategory;
  sport: string | null;
  deadline: string | null;
  createdAt: string;
  updatedAt: string;
};

export type KgOutcome = {
  id: string;
  label: string;
  impliedProb: number;
  resolvedAs: OutcomeResolution;
};

export type KgAssertion = {
  id: string;
  predicate: AssertionPredicate;
  confidence: number;
  reasoning: string;
  source: string;
  model: string;
  createdAt: string;
};

export type PriceSnapshot = {
  id: string;
  price: number;
  volume: number;
  liquidity: number;
  timestamp: string;
};

export type KgMarket = {
  id: string;
  question: string;
  description: string;
  slug: string | null;
  category: EventCategory;
  rawCategory: string | null;
  price: number;
  volume: number;
  liquidity: number;
  status: MarketStatus;
  resolvedAs: "YES" | "NO" | null;
  resolutionDate: string | null;
  isLeg: boolean;
  legOrder: number | null;
  fetchedAt: string;
  eventId: string | null;
  outcomes: KgOutcome[];
};

export type RelatedMarket = {
  marketId: string;
  estimatedRho: number;
  correlationType: CorrelationType;
};

export type MarketClassification = {
  isLeg: boolean;
  parentEvent: Pick<KgEvent, "id" | "title" | "category" | "sport"> | null;
  legOrder: number | null;
  legLabel: string | null;
  precedes: string[];
  correlatedWith: RelatedMarket[];
  confidence: number;
  reasoning: string;
  source: string;
  model: string;
};

export type PrecedesEdge = {
  marketId: string;
  confidence: number;
  assertedBy: string;
};

export type CorrelatedEdge = {
  marketId: string;
  estimatedRho: number;
  correlationType: CorrelationType;
  confidence: number;
  assertedBy: string;
};

export type SearchMarketResult = {
  id: string;
  question: string;
  price: number;
  volume: number;
  liquidity: number;
  legOrder: number | null;
  eventTitle: string | null;
};

export type EventLeg = {
  id: string;
  question: string;
  price: number;
  volume: number;
  liquidity: number;
  legOrder: number | null;
  correlatedWith?: string[];
};

export type EventLegLookupResult = {
  event: { id: string; title: string } | null;
  legs: EventLeg[];
  missing_legs: number[];
  suggested_rho: number;
};

export type IngestRunStatus = {
  lastRunAt: string | null;
  processed: number;
  legsDetected: number;
  eventsCreated: number;
  errors: string[];
};

export type KgArticle = {
  id: string;
  title: string;
  url: string;
  source: string;
  summary: string;
  content: string;
  publishedAt: string | null;
  eventIds: string[];
  marketIds: string[];
  createdAt: string;
};
