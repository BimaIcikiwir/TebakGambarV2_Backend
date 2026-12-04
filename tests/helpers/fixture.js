import EmbeddedPostgres from "embedded-postgres";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import http from "node:http";
import OpenAI from "openai";
import { createPrisma } from "../../src/lib/prisma.js";
import { createOpenAIService } from "../../src/services/openaiService.js";
import { createApp } from "../../src/app.js";
import { readConfig } from "../../src/config/env.js";
export async function freePort() {
  const s = createServer();
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const port = s.address().port;
  await new Promise((r) => s.close(r));
  return port;
}
export async function createFixture(overrides = {}) {
  // Test URL is generated locally, never read from .env / Neon.
  const directory = await mkdtemp(join(tmpdir(), "tebakgambar-test-")),
    port = await freePort();
  const postgres = new EmbeddedPostgres({
    databaseDir: join(directory, "pg"),
    user: "postgres",
    password: "test-local-only",
    port,
    persistent: false,
    autoRehydrateSymlinks: true,
    postgresFlags: ["-h", "127.0.0.1", "-c", "unix_socket_directories="],
    onLog() {},
    onError() {},
  });
  await postgres.initialise();
  await postgres.start();
  const connectionString = `postgresql://postgres:test-local-only@127.0.0.1:${port}/postgres`;
  const client = postgres.getPgClient();
  await client.connect();
  await client.query(
    await readFile(
      new URL(
        "../../prisma/migrations/20261018115609_init_ke_neon/migration.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await client.query(
    `INSERT INTO image_predictions(image_url,image_base64,result_text,updated_at) VALUES('/uploads/legacy.jpg','legacy-bytes','legacy result',NOW())`,
  );
  await client.query(
    await readFile(new URL("../../migration.sql", import.meta.url), "utf8"),
  );
  const db = createPrisma(connectionString);
  await db.$connect();
  const provider = { calls: [], mode: "success", aborted: false };
  const mock = http.createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    provider.calls.push(JSON.parse(body));
    const mode = provider.mode;
    if (mode === "fail") {
      res.writeHead(429, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          error: {
            message: "simulated quota error",
            type: "insufficient_quota",
          },
        }),
      );
      return;
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const chunk = (delta, finish_reason = null, usage) =>
      res.write(
        `data: ${JSON.stringify({ id: "test-completion", object: "chat.completion.chunk", created: 1, model: "test-vision", choices: usage ? [] : [{ index: 0, delta, finish_reason }], ...(usage ? { usage } : {}) })}\n\n`,
      );
    let closed = false;
    res.on("close", () => {
      closed = true;
      provider.aborted = true;
    });
    if (mode === "timeout") {
      const t = setInterval(() => {
        if (closed) clearInterval(t);
        else res.write(": waiting\n\n");
      }, 100);
      return;
    }
    for (const text of [
      "Ini jawaban ",
      "uji integrasi. ",
      "Konteks gambar diterima.",
    ]) {
      if (closed) return;
      chunk({ content: text });
      await new Promise((r) => setTimeout(r, mode === "slow" ? 700 : 25));
      if (mode === "partial") {
        res.destroy();
        return;
      }
    }
    chunk({}, mode === "length" ? "length" : "stop");
    chunk({}, null, {
      prompt_tokens: 100,
      completion_tokens: 20,
      total_tokens: 120,
    });
    res.end("data: [DONE]\n\n");
  });
  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  const config = readConfig({
    NODE_ENV: "test",
    DATABASE_URL: connectionString,
    OPENAI_API_KEY: "test-only-placeholder",
    OPENAI_MODEL: "test-vision",
    CORS_ORIGINS: "http://localhost:5173",
    ...overrides,
  });
  const sdk = new OpenAI({
    apiKey: "test-only-placeholder",
    baseURL: `http://127.0.0.1:${mock.address().port}/v1`,
    maxRetries: 0,
  });
  const app = createApp({ db, config, ai: createOpenAIService(config, sdk) });
  return {
    app,
    db,
    provider,
    config,
    client,
    connectionString,
    async close() {
      await db.$disconnect();
      await client.end();
      mock.closeAllConnections();
      await new Promise((r) => mock.close(r));
      await postgres.stop();
      await rm(directory, { recursive: true, force: true });
    },
  };
}
