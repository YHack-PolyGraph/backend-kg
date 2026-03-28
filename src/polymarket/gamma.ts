import { z } from "zod";

const marketSchema = z
  .object({
    id: z.union([z.string(), z.number()]).optional(),
    condition_id: z.string().optional(),
    question: z.string().optional(),
    title: z.string().optional(),
    description: z.string().optional(),
    slug: z.string().optional(),
    liquidity: z.union([z.string(), z.number()]).optional(),
    volume: z.union([z.string(), z.number()]).optional(),
    volume24hr: z.union([z.string(), z.number()]).optional(),
    category: z.string().optional(),
    end_date_iso: z.string().optional(),
    endDate: z.string().optional(),
    active: z.boolean().optional(),
    closed: z.boolean().optional(),
    outcomePrices: z.string().optional(),
  })
  .passthrough();

export type GammaMarket = z.infer<typeof marketSchema>;

export async function fetchOpenMarkets(
  baseUrl: string,
  limit: number,
  category?: string
): Promise<GammaMarket[]> {
  const url = new URL("/markets", baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
  url.searchParams.set("limit", String(Math.min(limit, 500)));
  url.searchParams.set("closed", "false");
  if (category) {
    url.searchParams.set("category", category);
  }

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Gamma API error ${res.status}: ${await res.text()}`);
  }
  const json: unknown = await res.json();
  if (!Array.isArray(json)) {
    throw new Error("Gamma API: expected array of markets");
  }

  const out: GammaMarket[] = [];
  for (const row of json) {
    const parsed = marketSchema.safeParse(row);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

export async function fetchMarketById(
  baseUrl: string,
  marketId: string
): Promise<GammaMarket> {
  const url = new URL(`/markets/${marketId}`, baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Gamma API error ${res.status}: ${await res.text()}`);
  }
  const json: unknown = await res.json();
  const parsed = marketSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`Gamma API: invalid market payload for ${marketId}`);
  }
  return parsed.data;
}
