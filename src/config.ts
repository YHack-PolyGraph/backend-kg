import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  OPENAI_API_KEY: z.string().min(1).optional(),
  OPENAI_BASE_URL: z.string().url().optional(),
  /** Use your K2 Think V2 deployment here (OpenAI-compatible), e.g. https://api.your-host/v1 */
  MODEL: z.string().default("gpt-4o-mini"),
  DATABASE_PATH: z.string().default("./data/kg.sqlite"),
  PORT: z.coerce.number().default(3000),
  /** Polymarket Gamma API base (public). */
  GAMMA_API_URL: z.string().url().default("https://gamma-api.polymarket.com"),
  /** Default batch size for POST /sync/polymarket and seed script. */
  POLYMARKET_SYNC_LIMIT: z.coerce.number().int().min(1).max(500).default(40),
  /** Use prediction-market system prompt for /ask (recommended for this project). */
  PROMPT_PROFILE: z.enum(["prediction", "generic"]).default("prediction"),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(): Config {
  return envSchema.parse(process.env);
}
