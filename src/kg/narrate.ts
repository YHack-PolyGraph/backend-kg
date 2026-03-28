import type OpenAI from "openai";
import { KnowledgeGraphStore } from "./store.js";
import type { EventLeg } from "./types.js";

function describeRho(rho: number): string {
  if (rho < 0.2) return "near-independent, so the legs are only loosely tied together";
  if (rho < 0.5) return "moderately positive, so the legs should move together some of the time";
  if (rho < 0.8) return "strongly positive, so one leg improving probably lifts the rest";
  return "very high, so these legs are behaving almost like the same bet";
}

function buildNarrationFallback(legs: EventLeg[], rho: number): string {
  const ordered = [...legs].sort(
    (left, right) => (left.legOrder ?? Number.MAX_SAFE_INTEGER) - (right.legOrder ?? Number.MAX_SAFE_INTEGER)
  );
  const story = ordered.map((leg) => leg.question).join(" then ");
  const illiquid = ordered.filter((leg) => leg.liquidity < 10_000);
  const missingOrders = ordered
    .map((leg) => leg.legOrder)
    .filter((order): order is number => order != null);
  const gaps =
    missingOrders.length === 0
      ? []
      : Array.from({ length: Math.max(...missingOrders) }, (_, index) => index + 1).filter(
          (order) => !missingOrders.includes(order)
        );

  const concerns: string[] = [];
  if (gaps.length > 0) concerns.push(`there are missing ladder steps at leg ${gaps.join(", ")}`);
  if (illiquid.length > 0) concerns.push(`liquidity is thin on ${illiquid.length} leg${illiquid.length === 1 ? "" : "s"}`);
  if (concerns.length === 0) concerns.push("the ladder looks structurally complete");

  const assumption =
    rho < 0.3 ? "sequential dependence is probably modest" : "the legs are correlated in a way this demo has not statistically validated";

  return `${story}. Using rho=${rho.toFixed(2)} means the build assumes correlation is ${describeRho(rho)}. Main watchouts: ${concerns.join("; ")}. Illustrative only - assumes ${assumption}.`;
}

export async function narrateStrategy(
  openai: OpenAI | null,
  model: string,
  store: KnowledgeGraphStore,
  legs: EventLeg[],
  rho: number
): Promise<string> {
  const cacheKey = `narration:${JSON.stringify(legs.map((leg) => leg.id))}:${rho.toFixed(2)}`;
  const cached = store.getCached<string>(cacheKey);
  if (cached) return cached;

  if (!openai) {
    const fallback = buildNarrationFallback(legs, rho);
    store.setCached(cacheKey, fallback, 600);
    return fallback;
  }

  const userPrompt = `You are explaining a multi-leg prediction market strategy to a trader.
Selected legs:
${legs
  .map(
    (leg, index) =>
      `Leg ${index + 1}: ${leg.question} (price ${Math.round(leg.price * 100)}%, volume $${Math.round(
        leg.volume
      )}, liquidity $${Math.round(leg.liquidity)})`
  )
  .join("\n")}

Correlation assumption: rho=${rho.toFixed(2)}.
Write 3-5 plain English sentences explaining the sequential story, what the correlation means, and any concerns.
No bullet points. End with: "Illustrative only."`;

  const completion = await openai.chat.completions.create({
    model,
    messages: [{ role: "user", content: userPrompt }],
    temperature: 0.3,
  });

  const narration = completion.choices[0]?.message?.content?.trim() || buildNarrationFallback(legs, rho);
  store.setCached(cacheKey, narration, 600);
  return narration;
}
