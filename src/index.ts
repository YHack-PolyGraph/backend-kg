import { serve } from "@hono/node-server";
import OpenAI from "openai";
import { loadConfig } from "./config.js";
import { GraphStore } from "./graph/store.js";
import { createApp } from "./server.js";

const config = loadConfig();
const store = new GraphStore(config.DATABASE_PATH);

const openai = config.OPENAI_API_KEY
  ? new OpenAI({
      apiKey: config.OPENAI_API_KEY,
      baseURL: config.OPENAI_BASE_URL,
    })
  : null;

const app = createApp({ store, openai, config });

serve(
  {
    fetch: app.fetch,
    port: config.PORT,
  },
  (info) => {
    console.log(`Listening on http://localhost:${info.port}`);
  }
);
