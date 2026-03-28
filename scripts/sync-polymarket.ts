import "dotenv/config";
import { loadConfig } from "../src/config.js";
import { GraphStore } from "../src/graph/store.js";
import { syncPolymarketToStore } from "../src/polymarket/sync.js";

async function main() {
  const config = loadConfig();
  const store = new GraphStore(config.DATABASE_PATH);
  const result = await syncPolymarketToStore(
    store,
    config.GAMMA_API_URL,
    config.POLYMARKET_SYNC_LIMIT
  );
  console.log(
    `Fetched ${result.marketsFetched} markets, inserted ${result.triplesInserted} triples`
  );
  store.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
