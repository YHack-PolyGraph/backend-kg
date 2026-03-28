import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { z } from "zod";
import type OpenAI from "openai";
import type { Config } from "./config.js";
import type { GraphStore } from "./graph/store.js";
import { ingestGammaMarkets } from "./kg/ingest.js";
import { narrateStrategy } from "./kg/narrate.js";
import { runNaturalLanguageQuery } from "./kg/query.js";
import { KnowledgeGraphStore } from "./kg/store.js";
import { answerFromGraph } from "./llm/answer.js";
import { fetchMarketById, fetchOpenMarkets } from "./polymarket/gamma.js";
import { syncPolymarketToStore } from "./polymarket/sync.js";
import { retrieveSubgraph } from "./query/retrieve.js";

const tripleInput = z.object({
  subject: z.string().min(1),
  predicate: z.string().min(1),
  object: z.string().min(1),
});

const postTriplesBody = z.object({
  triples: z.array(tripleInput).min(1),
});

const askBody = z.object({
  question: z.string().min(1),
  hops: z.number().int().min(0).max(5).optional().default(2),
});

const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(10000).optional().default(1000),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

const syncPolymarketBody = z.object({
  limit: z.number().int().min(1).max(500).optional(),
});

const kgSearchQuery = z.object({
  q: z.string().min(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(10),
});

const narrateBody = z.object({
  legs: z
    .array(
      z.object({
        id: z.string(),
        question: z.string(),
        price: z.number(),
        volume: z.number(),
        liquidity: z.number(),
        legOrder: z.number().int().nullable(),
      })
    )
    .min(1),
  rho: z.number().min(0).max(1),
});

const kgQueryBody = z.object({
  question: z.string().min(1),
});

const ingestRunBody = z.object({
  category: z.string().optional(),
  limit: z.number().int().min(1).max(500).optional(),
});

const priceUpdateBody = z.object({
  price: z.number().min(0).max(1),
  volume: z.number().min(0),
  liquidity: z.number().min(0),
});

const articleInput = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  url: z.string().url(),
  source: z.string().min(1),
  summary: z.string().optional().default(""),
  content: z.string().optional().default(""),
  publishedAt: z.string().datetime().nullable().optional().default(null),
});

const articleIngestBody = z.object({
  articles: z.array(articleInput).min(1),
});

export type AppDeps = {
  store: GraphStore;
  openai: OpenAI | null;
  config: Config;
  kgStore?: KnowledgeGraphStore;
};

export function createApp(deps: AppDeps): Hono {
  const { store, openai, config } = deps;
  const kgStore = deps.kgStore ?? new KnowledgeGraphStore();
  const app = new Hono();

  app.get("/", (c) => {
    try {
      const html = readFileSync(join(process.cwd(), "public", "index.html"), "utf-8");
      return c.html(html);
    } catch {
      return c.text("Missing public/index.html", 404);
    }
  });

  app.get("/status", (c) =>
    c.json({
      llmReady: openai != null,
      promptProfile: config.PROMPT_PROFILE,
      gammaApi: config.GAMMA_API_URL,
    })
  );

  app.post("/triples", async (c) => {
    const raw = await c.req.json();
    const parsed = postTriplesBody.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.flatten() }, 400);
    }
    const ids = store.insertTriples(parsed.data.triples);
    return c.json({ inserted: ids.length, ids }, 201);
  });

  app.get("/triples", (c) => {
    const q = Object.fromEntries(new URL(c.req.url).searchParams);
    const parsed = listQuery.safeParse(q);
    if (!parsed.success) {
      return c.json({ error: parsed.error.flatten() }, 400);
    }
    const { limit, offset } = parsed.data;
    const rows = store.listTriples(limit, offset);
    return c.json({ count: store.count(), triples: rows });
  });

  app.post("/ask", async (c) => {
    if (!openai) {
      return c.json(
        { error: "OPENAI_API_KEY is not set; cannot run /ask." },
        503
      );
    }
    const raw = await c.req.json();
    const parsed = askBody.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.flatten() }, 400);
    }
    const { question, hops } = parsed.data;
    const usedTriples = retrieveSubgraph(store, question, hops);
    const result = await answerFromGraph(
      openai,
      config.MODEL,
      question,
      usedTriples,
      config.PROMPT_PROFILE
    );
    return c.json({
      answer: result.answer,
      usedTriples: result.usedTriples,
    });
  });

  app.get("/health", (c) => c.json({ ok: true }));

  app.post("/sync/polymarket", async (c) => {
    const raw = await c.req.json().catch(() => ({}));
    const parsed = syncPolymarketBody.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.flatten() }, 400);
    }
    const limit = parsed.data.limit ?? config.POLYMARKET_SYNC_LIMIT;
    try {
      const result = await syncPolymarketToStore(store, config.GAMMA_API_URL, limit);
      return c.json(result, 200);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return c.json({ error: message }, 502);
    }
  });

  app.get("/api/kg/search", (c) => {
    const q = Object.fromEntries(new URL(c.req.url).searchParams);
    const parsed = kgSearchQuery.safeParse(q);
    if (!parsed.success) {
      return c.json({ error: parsed.error.flatten() }, 400);
    }
    return c.json({ markets: kgStore.searchMarkets(parsed.data.q, parsed.data.limit) });
  });

  app.get("/api/kg/event/:event_id/legs", (c) => {
    const eventId = c.req.param("event_id");
    const cacheKey = `legs:${eventId}`;
    const cached = kgStore.getCached<ReturnType<typeof kgStore.getEventLegLookup>>(cacheKey);
    if (cached) return c.json(cached);

    const result = kgStore.getEventLegLookup(eventId);
    if (!result) {
      return c.json({ error: `Event ${eventId} not found` }, 404);
    }
    kgStore.setCached(cacheKey, result, 300);
    return c.json(result);
  });

  app.get("/api/kg/event/:event_id/articles", (c) => {
    const eventId = c.req.param("event_id");
    const event = kgStore.getEvent(eventId);
    if (!event) {
      return c.json({ error: `Event ${eventId} not found` }, 404);
    }
    return c.json({ event, articles: kgStore.getEventArticles(eventId) });
  });

  app.post("/api/kg/narrate", async (c) => {
    const raw = await c.req.json();
    const parsed = narrateBody.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.flatten() }, 400);
    }
    const narration = await narrateStrategy(openai, config.MODEL, kgStore, parsed.data.legs, parsed.data.rho);
    return c.json({ narration });
  });

  app.post("/api/kg/query", async (c) => {
    const raw = await c.req.json();
    const parsed = kgQueryBody.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.flatten() }, 400);
    }
    return c.json(runNaturalLanguageQuery(kgStore, parsed.data.question));
  });

  app.get("/api/kg/market/:market_id", (c) => {
    const marketId = c.req.param("market_id");
    const result = kgStore.getMarketDetails(marketId);
    if (!result) {
      return c.json({ error: `Market ${marketId} not found` }, 404);
    }
    return c.json(result);
  });

  app.get("/api/kg/market/:market_id/price-history", (c) => {
    const marketId = c.req.param("market_id");
    const history = kgStore.getPriceHistory(marketId);
    if (history.length === 0 && !kgStore.getMarketDetails(marketId)) {
      return c.json({ error: `Market ${marketId} not found` }, 404);
    }
    return c.json({ snapshots: history });
  });

  app.post("/api/kg/market/:market_id/price", async (c) => {
    const marketId = c.req.param("market_id");
    const raw = await c.req.json();
    const parsed = priceUpdateBody.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.flatten() }, 400);
    }
    const updated = kgStore.updateMarketPrice(marketId, parsed.data);
    if (!updated) {
      return c.json({ error: `Market ${marketId} not found` }, 404);
    }
    return c.json({ ok: true });
  });

  app.post("/api/kg/articles", async (c) => {
    const raw = await c.req.json();
    const parsed = articleIngestBody.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.flatten() }, 400);
    }
    const articles = parsed.data.articles.map((article) => kgStore.upsertArticle(article));
    return c.json({ inserted: articles.length, articles }, 201);
  });

  app.get("/api/kg/article/:article_id", (c) => {
    const articleId = c.req.param("article_id");
    const article = kgStore.getArticle(articleId);
    if (!article) {
      return c.json({ error: `Article ${articleId} not found` }, 404);
    }
    return c.json(article);
  });

  app.post("/api/ingest/run", async (c) => {
    const raw = await c.req.json().catch(() => ({}));
    const parsed = ingestRunBody.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.flatten() }, 400);
    }

    const limit = parsed.data.limit ?? config.POLYMARKET_SYNC_LIMIT;
    try {
      const markets = await fetchOpenMarkets(config.GAMMA_API_URL, limit, parsed.data.category);
      return c.json(ingestGammaMarkets(kgStore, markets));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      kgStore.setIngestStatus({
        lastRunAt: new Date().toISOString(),
        processed: 0,
        legsDetected: 0,
        eventsCreated: 0,
        errors: [message],
      });
      return c.json({ error: message }, 502);
    }
  });

  app.post("/api/ingest/market/:market_id", async (c) => {
    const marketId = c.req.param("market_id");
    try {
      const market = await fetchMarketById(config.GAMMA_API_URL, marketId);
      return c.json(ingestGammaMarkets(kgStore, [market]));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return c.json({ error: message }, 502);
    }
  });

  app.get("/api/ingest/status", (c) => c.json(kgStore.getIngestStatus()));

  return app;
}
