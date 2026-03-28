import { GraphStore } from "../graph/store.js";
import { buildAdjacency, subgraphFromSeeds } from "../graph/traverse.js";
import type { Triple } from "../graph/types.js";
import { allNodesFromTriples, buildSeedsFromQuestion, tokenizeQuestion } from "./seed.js";

function dedupeById(triples: Triple[]): Triple[] {
  const seen = new Set<number>();
  const out: Triple[] = [];
  for (const t of triples) {
    if (!seen.has(t.id)) {
      seen.add(t.id);
      out.push(t);
    }
  }
  return out;
}

/**
 * FTS + token seeds, then k-hop undirected expansion over the full graph.
 * If no seed exists in the graph but FTS returned rows, returns those triples only.
 */
export function retrieveSubgraph(
  store: GraphStore,
  question: string,
  hops: number
): Triple[] {
  const tokens = tokenizeQuestion(question);
  const ftsTriples = store.searchTokens(tokens);
  const allTriples = store.listAllTriples();
  if (allTriples.length === 0) return [];

  const allNodes = allNodesFromTriples(allTriples);
  const seeds = buildSeedsFromQuestion(question, ftsTriples, allNodes);

  const adj = buildAdjacency(allTriples);
  const validSeeds = new Set<string>();
  for (const s of seeds) {
    if (adj.has(s)) validSeeds.add(s);
  }

  if (validSeeds.size === 0) {
    return dedupeById(ftsTriples);
  }

  return subgraphFromSeeds(allTriples, validSeeds, hops);
}

export { tokenizeQuestion };
