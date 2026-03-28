import type { Triple } from "./types.js";

export type LabeledEdge = {
  neighbor: string;
  predicate: string;
  tripleId: number;
};

/** Undirected adjacency: entity string -> neighbors with edge labels and source triple id. */
export function buildAdjacency(triples: Triple[]): Map<string, LabeledEdge[]> {
  const adj = new Map<string, LabeledEdge[]>();

  function addEdge(a: string, b: string, predicate: string, tripleId: number) {
    const listA = adj.get(a) ?? [];
    listA.push({ neighbor: b, predicate, tripleId });
    adj.set(a, listA);

    const listB = adj.get(b) ?? [];
    listB.push({ neighbor: a, predicate, tripleId });
    adj.set(b, listB);
  }

  for (const t of triples) {
    addEdge(t.subject, t.object, t.predicate, t.id);
  }

  return adj;
}

/** Collect triple ids on edges encountered by BFS from seeds up to `hops` undirected steps. */
export function collectTripleIdsWithinHops(
  adj: Map<string, LabeledEdge[]>,
  seeds: Set<string>,
  hops: number
): Set<number> {
  const tripleIds = new Set<number>();
  if (hops < 0) return tripleIds;

  const queue: { node: string; d: number }[] = [];
  const seen = new Set<string>();

  for (const s of seeds) {
    if (adj.has(s) && !seen.has(s)) {
      seen.add(s);
      queue.push({ node: s, d: 0 });
    }
  }

  let qi = 0;
  while (qi < queue.length) {
    const { node, d } = queue[qi++]!;

    for (const e of adj.get(node) ?? []) {
      tripleIds.add(e.tripleId);
      if (d < hops && !seen.has(e.neighbor)) {
        seen.add(e.neighbor);
        queue.push({ node: e.neighbor, d: d + 1 });
      }
    }
  }

  return tripleIds;
}

export function triplesByIds(all: Triple[], ids: Set<number>): Triple[] {
  const map = new Map(all.map((t) => [t.id, t]));
  return [...ids].map((id) => map.get(id)).filter((t): t is Triple => t != null);
}

/** Full pipeline: adjacency from triples, expand from seeds, return subgraph triples. */
export function subgraphFromSeeds(allTriples: Triple[], seeds: Set<string>, hops: number): Triple[] {
  const adj = buildAdjacency(allTriples);
  const ids = collectTripleIdsWithinHops(adj, seeds, hops);
  return triplesByIds(allTriples, ids);
}
