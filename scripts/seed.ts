import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../src/config.js";
import { GraphStore } from "../src/graph/store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.join(__dirname, "..", "fixtures", "sample-triples.json");

async function main() {
  const config = loadConfig();
  const raw = fs.readFileSync(fixturePath, "utf-8");
  const triples = JSON.parse(raw) as { subject: string; predicate: string; object: string }[];

  const store = new GraphStore(config.DATABASE_PATH);
  const ids = store.insertTriples(triples);
  console.log(`Inserted ${ids.length} triples into ${config.DATABASE_PATH}`);
  store.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
