import type { GraphStore } from "../graph/store.js";
import { fetchOpenMarkets } from "./gamma.js";
import { marketsToTriples } from "./toTriples.js";

export type SyncResult = {
  marketsFetched: number;
  triplesInserted: number;
  tripleIds: number[];
};

export async function syncPolymarketToStore(
  store: GraphStore,
  gammaBaseUrl: string,
  limit: number
): Promise<SyncResult> {
  const markets = await fetchOpenMarkets(gammaBaseUrl, limit);
  const triples = marketsToTriples(markets);
  const tripleIds = store.insertTriples(triples);
  return {
    marketsFetched: markets.length,
    triplesInserted: tripleIds.length,
    tripleIds,
  };
}
