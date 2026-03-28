import { afterEach, describe, expect, it, vi } from "vitest";
import OpenAI from "openai";
import { loadConfig } from "./config.js";
import type { TripleInput } from "./graph/types.js";
import { createApp } from "./server.js";

vi.mock("./graph/store.js", () => {
  class MockGraphStore {
    constructor(_path: string) {}

    private triples: { id: number; subject: string; predicate: string; object: string }[] = [];
    private nextId = 1;

    insertTriples(rows: TripleInput[]): number[] {
      const ids: number[] = [];
      for (const r of rows) {
        const id = this.nextId++;
        this.triples.push({ id, ...r });
        ids.push(id);
      }
      return ids;
    }

    searchTokens(tokens: string[]): { id: number; subject: string; predicate: string; object: string }[] {
      const lower = tokens.map((t) => t.toLowerCase());
      return this.triples.filter((t) => {
        const s = `${t.subject} ${t.predicate} ${t.object}`.toLowerCase();
        return lower.some((w) => s.includes(w));
      });
    }

    listAllTriples() {
      return [...this.triples];
    }

    listTriples(limit: number, offset: number) {
      return this.triples.slice(offset, offset + limit);
    }

    count() {
      return this.triples.length;
    }

    close() {}
  }

  return { GraphStore: MockGraphStore };
});

import { GraphStore } from "./graph/store.js";

const sampleMarkets = [
  {
    id: "m1",
    question: "Will the Lakers win Round 1 in 2026?",
    slug: "lakers-round-1-2026",
    category: "Sports",
    liquidity: 15000,
    volume: 45000,
    outcomePrices: "[0.62,0.38]",
    end_date_iso: "2026-04-25T00:00:00.000Z",
    active: true,
    closed: false,
  },
  {
    id: "m2",
    question: "Will the Lakers win Round 2 in 2026?",
    slug: "lakers-round-2-2026",
    category: "Sports",
    liquidity: 14000,
    volume: 38000,
    outcomePrices: "[0.44,0.56]",
    end_date_iso: "2026-05-12T00:00:00.000Z",
    active: true,
    closed: false,
  },
  {
    id: "m3",
    question: "Will the Lakers win the Western Conference Finals in 2026?",
    slug: "lakers-west-finals-2026",
    category: "Sports",
    liquidity: 13000,
    volume: 32000,
    outcomePrices: "[0.31,0.69]",
    end_date_iso: "2026-05-28T00:00:00.000Z",
    active: true,
    closed: false,
  },
  {
    id: "m4",
    question: "Will the Lakers win the NBA Championship in 2026?",
    slug: "lakers-nba-finals-2026",
    category: "Sports",
    liquidity: 12500,
    volume: 50000,
    outcomePrices: "[0.22,0.78]",
    end_date_iso: "2026-06-20T00:00:00.000Z",
    active: true,
    closed: false,
  },
] as const;

describe("POST /ask", () => {
  let store: InstanceType<typeof GraphStore>;

  afterEach(() => {
    store.close();
  });

  it("sends retrieved triples to the model and returns answer", async () => {
    store = new GraphStore(":memory:");
    store.insertTriples([
      { subject: "Alice", predicate: "worksAt", object: "Acme Corp" },
      { subject: "Acme Corp", predicate: "locatedIn", object: "Boston" },
    ]);

    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          id: "chatcmpl-test",
          object: "chat.completion",
          created: 0,
          model: "gpt-4o-mini",
          choices: [
            {
              index: 0,
              message: {
                role: "assistant",
                content: "Alice works in Boston because Acme Corp is in Boston.",
              },
              finish_reason: "stop",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const openai = new OpenAI({
      apiKey: "test-key",
      fetch: fetchMock as any,
    });

    const config = loadConfig();
    const app = createApp({ store, openai, config });

    const res = await app.request("http://localhost/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: "Where does Alice work and where is that company?",
        hops: 2,
      }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      answer: string;
      usedTriples: { subject: string; predicate: string; object: string }[];
    };
    expect(body.answer).toContain("Boston");
    expect(body.usedTriples.length).toBeGreaterThanOrEqual(1);

    expect(fetchMock).toHaveBeenCalled();
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit] | undefined;
    expect(call).toBeDefined();
    const init = call![1];
    expect(init?.body).toBeDefined();
    const rawBody = init!.body as string;
    const reqBody = JSON.parse(rawBody) as {
      messages: { content: string }[];
    };
    const userContent = reqBody.messages.find((m) => m.content.includes("Alice"))?.content ?? "";
    expect(userContent).toContain("Acme Corp");
    expect(userContent).toContain("locatedIn");
  });
});

describe("KG endpoints", () => {
  let store: InstanceType<typeof GraphStore>;

  afterEach(() => {
    store.close();
    vi.restoreAllMocks();
  });

  it("ingests a ladder, serves ordered legs, query results, narration, and price history", async () => {
    store = new GraphStore(":memory:");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes("/markets/m4")) {
          return new Response(JSON.stringify(sampleMarkets[3]), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify(sampleMarkets), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      })
    );

    const config = loadConfig();
    const app = createApp({ store, openai: null, config });

    const ingestRes = await app.request("http://localhost/api/ingest/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category: "sports", limit: 10 }),
    });

    expect(ingestRes.status).toBe(200);
    expect(await ingestRes.json()).toMatchObject({
      processed: 4,
      legs_detected: 4,
      events_created: 1,
    });

    const searchRes = await app.request("http://localhost/api/kg/search?q=lakers+championship");
    expect(searchRes.status).toBe(200);
    const searchBody = (await searchRes.json()) as {
      markets: { eventTitle: string | null }[];
    };
    expect(searchBody.markets.length).toBeGreaterThan(0);
    expect(searchBody.markets.some((market) => market.eventTitle?.includes("Lakers NBA Championship 2026"))).toBe(true);

    const legsRes = await app.request("http://localhost/api/kg/event/lakers-nba-championship-2026/legs");
    expect(legsRes.status).toBe(200);
    const legsBody = (await legsRes.json()) as {
      event: { id: string; title: string };
      legs: {
        id: string;
        question: string;
        price: number;
        volume: number;
        liquidity: number;
        legOrder: number | null;
      }[];
      missing_legs: number[];
      suggested_rho: number;
    };
    expect(legsBody.event.id).toBe("lakers-nba-championship-2026");
    expect(legsBody.legs.map((leg) => leg.legOrder)).toEqual([1, 2, 3, 4]);
    expect(legsBody.missing_legs).toEqual([]);
    expect(legsBody.suggested_rho).toBeGreaterThan(0.3);

    const queryRes = await app.request("http://localhost/api/kg/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "find all legs for Lakers championship" }),
    });
    expect(queryRes.status).toBe(200);
    const queryBody = (await queryRes.json()) as {
      cypher: string;
      results: { id: string }[];
    };
    expect(queryBody.cypher).toContain("MATCH (e:Event)-[:HAS_MARKET]->(m:Market)");
    expect(queryBody.results.map((row) => row.id)).toEqual(["m1", "m2", "m3", "m4"]);

    const marketRes = await app.request("http://localhost/api/kg/market/m3");
    expect(marketRes.status).toBe(200);
    const marketBody = (await marketRes.json()) as {
      market: { id: string; legOrder: number | null };
      correlatedMarkets: { marketId: string }[];
      priceHistory: { price: number }[];
      relatedArticles: { id: string }[];
    };
    expect(marketBody.market.id).toBe("m3");
    expect(marketBody.market.legOrder).toBe(3);
    expect(marketBody.correlatedMarkets.length).toBeGreaterThan(0);
    expect(marketBody.priceHistory.length).toBe(1);

    const articleRes = await app.request("http://localhost/api/kg/articles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        articles: [
          {
            id: "a1",
            title: "Lakers close in on another NBA title run",
            url: "https://example.com/lakers-title",
            source: "Example News",
            summary: "The Lakers advanced toward the Western Conference Finals.",
            content: "Analysts say the Lakers are lining up a deep NBA Championship push after Round 2.",
            publishedAt: "2026-05-15T12:00:00.000Z",
          },
        ],
      }),
    });
    expect(articleRes.status).toBe(201);
    const articleBody = (await articleRes.json()) as {
      inserted: number;
      articles: { id: string; eventIds: string[]; marketIds: string[] }[];
    };
    expect(articleBody.inserted).toBe(1);
    expect(articleBody.articles[0].eventIds).toContain("lakers-nba-championship-2026");
    expect(articleBody.articles[0].marketIds.length).toBeGreaterThan(0);

    const eventArticlesRes = await app.request("http://localhost/api/kg/event/lakers-nba-championship-2026/articles");
    expect(eventArticlesRes.status).toBe(200);
    const eventArticlesBody = (await eventArticlesRes.json()) as {
      articles: { id: string }[];
    };
    expect(eventArticlesBody.articles.map((article) => article.id)).toContain("a1");

    const marketWithArticlesRes = await app.request("http://localhost/api/kg/market/m3");
    const marketWithArticlesBody = (await marketWithArticlesRes.json()) as {
      relatedArticles: { id: string }[];
    };
    expect(marketWithArticlesBody.relatedArticles.map((article) => article.id)).toContain("a1");

    const narrationRes = await app.request("http://localhost/api/kg/narrate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ legs: legsBody.legs, rho: 0.55 }),
    });
    expect(narrationRes.status).toBe(200);
    const narrationBody = (await narrationRes.json()) as { narration: string };
    expect(narrationBody.narration).toContain("rho=0.55");
    expect(narrationBody.narration).toContain("Illustrative only");

    const priceUpdateRes = await app.request("http://localhost/api/kg/market/m4/price", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ price: 0.27, volume: 52000, liquidity: 12800 }),
    });
    expect(priceUpdateRes.status).toBe(200);

    const historyRes = await app.request("http://localhost/api/kg/market/m4/price-history");
    expect(historyRes.status).toBe(200);
    const historyBody = (await historyRes.json()) as { snapshots: { price: number }[] };
    expect(historyBody.snapshots.length).toBe(2);

    const ingestSingleRes = await app.request("http://localhost/api/ingest/market/m4", {
      method: "POST",
    });
    expect(ingestSingleRes.status).toBe(200);

    const statusRes = await app.request("http://localhost/api/ingest/status");
    expect(statusRes.status).toBe(200);
    const statusBody = (await statusRes.json()) as { processed: number; errors: string[] };
    expect(statusBody.errors).toEqual([]);
    expect(statusBody.processed).toBeGreaterThan(0);
  });
});
