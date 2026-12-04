import { readConfig } from "./src/config/env.js";
import { createPrisma } from "./src/lib/prisma.js";
import { createOpenAIService } from "./src/services/openaiService.js";
import { createApp } from "./src/app.js";
const config = readConfig(),
  db = createPrisma(config.DATABASE_URL);
await db.$connect();
const app = createApp({ db, config, ai: createOpenAIService(config) });
const server = app.listen(config.PORT, "0.0.0.0", () =>
  console.log(`TebakGambar berjalan di port ${config.PORT}`),
);
server.requestTimeout = 30000;
server.headersTimeout = 15000;
let stopping = false;
for (const s of ["SIGINT", "SIGTERM"])
  process.on(s, () => {
    if (stopping) return;
    stopping = true;
    server.close(async () => {
      await db.$disconnect();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), config.AI_TIMEOUT_MS + 5000).unref();
  });
