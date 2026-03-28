import { describe, expect, it } from "vitest";
import type { Triple } from "./types.js";
import { buildAdjacency, collectTripleIdsWithinHops, subgraphFromSeeds } from "./traverse.js";

const sample: Triple[] = [
  { id: 1, subject: "Alice", predicate: "worksAt", object: "Acme Corp" },
  { id: 2, subject: "Acme Corp", predicate: "locatedIn", object: "Boston" },
  { id: 3, subject: "Bob", predicate: "worksAt", object: "Globex" },
];

describe("buildAdjacency", () => {
  it("connects subject and object bidirectionally", () => {
    const adj = buildAdjacency(sample);
    expect(adj.get("Alice")?.map((e) => e.neighbor)).toContain("Acme Corp");
    expect(adj.get("Acme Corp")?.map((e) => e.neighbor)).toContain("Alice");
  });
});

describe("collectTripleIdsWithinHops", () => {
  it("includes incident triples at hop 0", () => {
    const adj = buildAdjacency(sample);
    const ids = collectTripleIdsWithinHops(adj, new Set(["Alice"]), 0);
    expect(ids.has(1)).toBe(true);
    expect(ids.has(2)).toBe(false);
  });

  it("includes multi-hop triples", () => {
    const adj = buildAdjacency(sample);
    const ids = collectTripleIdsWithinHops(adj, new Set(["Alice"]), 2);
    expect(ids.has(1)).toBe(true);
    expect(ids.has(2)).toBe(true);
  });
});

describe("subgraphFromSeeds", () => {
  it("returns triples reachable within hops", () => {
    const sub = subgraphFromSeeds(sample, new Set(["Alice"]), 2);
    const ids = sub.map((t) => t.id).sort((a, b) => a - b);
    expect(ids).toEqual([1, 2]);
  });
});
