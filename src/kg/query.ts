import { KnowledgeGraphStore } from "./store.js";

type QueryExecutionResult = {
  cypher: string;
  results: Record<string, unknown>[];
};

function extractSearchTerm(question: string): string {
  return question
    .replace(/\b(find|show|get|list|all|legs|for|event|markets|about|the|please)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function runNaturalLanguageQuery(store: KnowledgeGraphStore, question: string): QueryExecutionResult {
  const normalized = question.trim().toLowerCase();
  const searchTerm = extractSearchTerm(question);

  if (normalized.includes("leg")) {
    const event = store.getEventByQuery(searchTerm);
    const cypher = `MATCH (e:Event)-[:HAS_MARKET]->(m:Market)
WHERE toLower(e.title) CONTAINS toLower($query) OR e.id = $query
RETURN m.id AS id, m.question AS question, m.price AS price, m.volume AS volume, m.liquidity AS liquidity, m.legOrder AS legOrder
ORDER BY m.legOrder ASC
LIMIT 20`;

    if (!event) return { cypher, results: [] };
    const lookup = store.getEventLegLookup(event.id);
    return {
      cypher,
      results: lookup?.legs.map((leg) => ({
        id: leg.id,
        question: leg.question,
        price: leg.price,
        volume: leg.volume,
        liquidity: leg.liquidity,
        legOrder: leg.legOrder,
      })) ?? [],
    };
  }

  const cypher = `MATCH (m:Market)
WHERE toLower(m.question) CONTAINS toLower($query)
RETURN m.id AS id, m.question AS question, m.price AS price, m.volume AS volume, m.liquidity AS liquidity, m.legOrder AS legOrder
ORDER BY m.volume DESC
LIMIT 20`;

  return {
    cypher,
    results: store.searchMarkets(searchTerm || question, 20).map((market) => ({
      id: market.id,
      question: market.question,
      price: market.price,
      volume: market.volume,
      liquidity: market.liquidity,
      legOrder: market.legOrder,
    })),
  };
}
