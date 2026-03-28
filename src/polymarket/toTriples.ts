import type { TripleInput } from "../graph/types.js";
import type { GammaMarket } from "./gamma.js";

function idOf(m: GammaMarket): string {
  if (m.id != null) return String(m.id);
  if (m.condition_id) return m.condition_id;
  if (m.slug) return m.slug;
  return `unknown-${hash(JSON.stringify(m))}`;
}

function hash(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return String(h);
}

/**
 * Map Polymarket Gamma markets into RDF-style triples for the local KG.
 * Subjects are stable URIs under `pm:market:` so retrieval can chain by id.
 */
export function marketsToTriples(markets: GammaMarket[]): TripleInput[] {
  const triples: TripleInput[] = [];

  for (const m of markets) {
    const mid = idOf(m);
    const subj = `pm:market:${mid}`;

    triples.push({ subject: subj, predicate: "rdf:type", object: "pm:PredictionMarket" });

    const q = m.question ?? m.title;
    if (q) {
      triples.push({ subject: subj, predicate: "pm:question", object: q });
    }
    if (m.slug) {
      triples.push({ subject: subj, predicate: "pm:slug", object: m.slug });
    }
    if (m.category) {
      triples.push({ subject: subj, predicate: "pm:category", object: m.category });
      triples.push({
        subject: `pm:category:${m.category}`,
        predicate: "pm:includesMarket",
        object: subj,
      });
    }
    if (m.liquidity != null) {
      triples.push({ subject: subj, predicate: "pm:liquidity", object: String(m.liquidity) });
    }
    const vol = m.volume24hr ?? m.volume;
    if (vol != null) {
      triples.push({ subject: subj, predicate: "pm:volume", object: String(vol) });
    }
    const end = m.end_date_iso ?? m.endDate;
    if (end) {
      triples.push({ subject: subj, predicate: "pm:endDate", object: end });
    }
    if (m.active != null) {
      triples.push({ subject: subj, predicate: "pm:active", object: String(m.active) });
    }
    if (m.closed != null) {
      triples.push({ subject: subj, predicate: "pm:closed", object: String(m.closed) });
    }
    if (m.outcomePrices) {
      triples.push({ subject: subj, predicate: "pm:outcomePricesJson", object: m.outcomePrices });
    }
  }

  return triples;
}
