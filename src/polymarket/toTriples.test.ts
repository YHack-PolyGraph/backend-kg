import { describe, expect, it } from "vitest";
import { marketsToTriples } from "./toTriples.js";

describe("marketsToTriples", () => {
  it("emits core pm: triples", () => {
    const triples = marketsToTriples([
      {
        id: "1",
        question: "Will it rain?",
        slug: "rain",
        category: "Weather",
        liquidity: 123,
      },
    ]);
    const subj = "pm:market:1";
    const preds = new Set(triples.map((t) => `${t.subject}|${t.predicate}`));
    expect(preds.has(`${subj}|pm:question`)).toBe(true);
    expect(preds.has(`${subj}|pm:category`)).toBe(true);
    expect(triples.some((t) => t.object === "Weather" && t.predicate === "pm:category")).toBe(
      true
    );
  });
});
