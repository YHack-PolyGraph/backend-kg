const STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "have",
  "has",
  "had",
  "do",
  "does",
  "did",
  "will",
  "would",
  "could",
  "should",
  "may",
  "might",
  "must",
  "shall",
  "can",
  "need",
  "to",
  "of",
  "in",
  "for",
  "on",
  "with",
  "at",
  "by",
  "from",
  "as",
  "into",
  "through",
  "during",
  "before",
  "after",
  "above",
  "below",
  "between",
  "under",
  "again",
  "further",
  "then",
  "once",
  "here",
  "there",
  "when",
  "where",
  "why",
  "how",
  "all",
  "each",
  "few",
  "more",
  "most",
  "other",
  "some",
  "such",
  "no",
  "nor",
  "not",
  "only",
  "own",
  "same",
  "so",
  "than",
  "too",
  "very",
  "just",
  "and",
  "but",
  "if",
  "or",
  "because",
  "until",
  "while",
  "what",
  "which",
  "who",
  "whom",
  "this",
  "that",
  "these",
  "those",
  "am",
  "i",
  "you",
  "he",
  "she",
  "it",
  "we",
  "they",
  "me",
  "him",
  "her",
  "us",
  "them",
  "my",
  "your",
  "his",
  "its",
  "our",
  "their",
  "does",
  "did",
]);

export function tokenizeQuestion(q: string): string[] {
  return q
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
}

import type { Triple } from "../graph/types.js";

/**
 * Seeds = question tokens + subjects/objects from FTS-matched triples.
 * Also adds any graph node that exactly equals a token (case-insensitive).
 */
export function buildSeedsFromQuestion(
  question: string,
  ftsTriples: Triple[],
  allNodeNames: Set<string>
): Set<string> {
  const seeds = new Set<string>();
  const tokens = tokenizeQuestion(question);
  for (const t of tokens) {
    seeds.add(t);
    for (const n of allNodeNames) {
      if (n.toLowerCase() === t) seeds.add(n);
    }
  }
  for (const tr of ftsTriples) {
    seeds.add(tr.subject);
    seeds.add(tr.object);
  }
  return seeds;
}

export function allNodesFromTriples(triples: Triple[]): Set<string> {
  const s = new Set<string>();
  for (const t of triples) {
    s.add(t.subject);
    s.add(t.object);
  }
  return s;
}
