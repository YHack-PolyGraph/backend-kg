import OpenAI from "openai";
import type { Triple } from "../graph/types.js";

const SYSTEM_GENERIC = `You are a careful assistant that answers ONLY using the knowledge graph triples provided below.
Rules:
- Each fact is given as: subject | predicate | object
- You may chain facts logically when the chain is explicit in the triples (e.g. A worksAt B and B locatedIn C implies A's workplace is in C).
- If the triples do not contain enough information to answer, reply that you cannot determine the answer from the given knowledge.
- Do not invent entities, relations, or facts not supported by the triples.
- Be concise.`;

const SYSTEM_PREDICTION = `You are a prediction-market research assistant. Answer ONLY using the knowledge graph triples below.
Triples use Polymarket-style nodes (e.g. pm:market:*, pm:category:*) and predicates like pm:question, pm:category, pm:liquidity, pm:endDate, pm:outcomePricesJson.
Rules:
- Summarize or compare markets only when those facts appear in the triples.
- If outcomePricesJson is present, treat it as opaque text from the graph—do not invent numbers or parse beyond what is literally shown.
- If the question requires information not in the triples, say you cannot determine it from the current graph.
- Be concise.`;

function formatTriples(triples: Triple[]): string {
  if (triples.length === 0) return "(no triples provided)";
  return triples.map((t) => `${t.subject} | ${t.predicate} | ${t.object}`).join("\n");
}

export type AnswerResult = {
  answer: string;
  usedTriples: Triple[];
};

export type PromptProfile = "prediction" | "generic";

export async function answerFromGraph(
  openai: OpenAI,
  model: string,
  question: string,
  triples: Triple[],
  profile: PromptProfile = "generic"
): Promise<AnswerResult> {
  const system =
    profile === "prediction" ? SYSTEM_PREDICTION : SYSTEM_GENERIC;
  const user = `Knowledge graph triples:\n${formatTriples(triples)}\n\nQuestion: ${question}`;

  const completion = await openai.chat.completions.create({
    model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    temperature: 0.2,
  });

  const text = completion.choices[0]?.message?.content?.trim() ?? "";
  return {
    answer: text || "No response from model.",
    usedTriples: triples,
  };
}
