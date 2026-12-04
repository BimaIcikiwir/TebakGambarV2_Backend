import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createFixture } from "./helpers/fixture.js";
import { createApp } from "../src/app.js";
import { createOpenAIService } from "../src/services/openaiService.js";
import { createConversationService } from "../src/services/conversationService.js";
let f, a, b, image, cid, imageId, oldCookie, cookie;
const mut = (r) =>
  r
    .set("X-Requested-With", "TebakGambar")
    .set("Origin", "http://localhost:5173");
const events = (t) =>
  t
    .split("\n\n")
    .filter((s) => s.startsWith("event:"))
    .map((s) => ({
      event: s.split("\n")[0].slice(7),
      data: JSON.parse(s.split("\ndata: ")[1]),
    }));
function send(agent, id, content, o = {}) {
  let r = mut(agent.post(`/api/conversations/${id}/messages`))
    .field("content", content)
    .field("requestId", o.requestId || randomUUID())
    .field("imageIds", JSON.stringify(o.imageIds || []));
  return o.image
    ? r.attach("image", o.image, {
        filename: "photo.png",
        contentType: "image/png",
      })
    : r;
}
const create = async (agent) =>
  (await mut(agent.post("/api/conversations")).send({}).expect(201)).body
    .conversation.id;
before(async () => {
  f = await createFixture({ AI_TIMEOUT_MS: "1000" });
  a = request.agent(f.app);
  b = request.agent(f.app);
  image = await sharp({
    create: { width: 120, height: 90, channels: 3, background: "#2255aa" },
  })
    .png()
    .toBuffer();
});
after(async () => {
  await f?.close();
});
test("migration preserves legacy and creates tables and foreign keys", async () => {
  assert.equal(await f.db.imagePrediction.count(), 1);
  assert.equal(
    (await f.db.imagePrediction.findFirst()).resultText,
    "legacy result",
  );
  const r = await f.client.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema='public'",
  );
  for (const t of [
    "users",
    "sessions",
    "conversations",
    "messages",
    "image_assets",
    "daily_usage",
    "image_predictions",
  ])
    assert.ok(r.rows.some((x) => x.table_name === t));
  const k = await f.client.query(
    "SELECT count(*)::int FROM information_schema.table_constraints WHERE constraint_type='FOREIGN KEY' AND table_schema='public'",
  );
  assert.equal(k.rows[0].count, 5);
});
test("migration rerun fails atomically", async () => {
  await assert.rejects(
    f.client.query(
      await readFile(new URL("../migration.sql", import.meta.url), "utf8"),
    ),
  );
  await f.client.query("ROLLBACK");
  assert.equal(await f.db.imagePrediction.count(), 1);
});
test("register hashes password and session, sets HttpOnly cookie", async () => {
  const r = await mut(a.post("/api/auth/register"))
    .send({
      name: "Alice",
      email: "Alice@example.com",
      password: "correct-password-42",
    })
    .expect(201);
  oldCookie = r.headers["set-cookie"][0].split(";")[0];
  assert.match(r.headers["set-cookie"][0], /HttpOnly/);
  assert.match(r.headers["set-cookie"][0], /SameSite=Lax/);
  assert.equal(r.body.user.email, "alice@example.com");
  assert.equal(r.body.user.passwordHash, undefined);
  assert.match((await f.db.user.findFirst()).passwordHash, /^scrypt\$/);
  assert.notEqual(
    (await f.db.session.findFirst()).tokenHash,
    oldCookie.split("=")[1],
  );
  await mut(b.post("/api/auth/register"))
    .send({
      name: "Bob",
      email: "bob@example.com",
      password: "correct-password-42",
    })
    .expect(201);
});
test("duplicate email, invalid input and incorrect credentials rejected", async () => {
  await mut(request(f.app).post("/api/auth/register"))
    .send({
      name: "Alice",
      email: "ALICE@example.com",
      password: "correct-password-42",
    })
    .expect(409);
  await mut(request(f.app).post("/api/auth/register"))
    .send({ name: "A", email: "bad", password: "short" })
    .expect(400);
  for (const email of ["alice@example.com", "missing@example.com"])
    await mut(request(f.app).post("/api/auth/login"))
      .send({ email, password: "wrong-password-42" })
      .expect(401);
});
test("login rotates session and me survives reload", async () => {
  const r = await mut(a.post("/api/auth/login"))
    .send({ email: "alice@example.com", password: "correct-password-42" })
    .expect(200);
  cookie = r.headers["set-cookie"][0].split(";")[0];
  await request(f.app).get("/api/auth/me").set("Cookie", oldCookie).expect(401);
  assert.equal(
    (await a.get("/api/auth/me").expect(200)).body.user.name,
    "Alice",
  );
});
test("CSRF CORS and unauthenticated access", async () => {
  await a.post("/api/conversations").expect(403);
  await mut(a.post("/api/conversations"))
    .set("Origin", "https://evil.example")
    .expect(403);
  await request(f.app).get("/api/conversations").expect(401);
  const r = await request(f.app)
    .options("/api/conversations")
    .set("Origin", "http://localhost:5173")
    .set("Access-Control-Request-Method", "POST")
    .expect(204);
  assert.equal(r.headers["access-control-allow-credentials"], "true");
});
test("ownership protects read rename delete and send", async () => {
  cid = await create(a);
  await b.get(`/api/conversations/${cid}`).expect(404);
  await mut(b.patch(`/api/conversations/${cid}`))
    .send({ title: "stolen" })
    .expect(404);
  await mut(b.delete(`/api/conversations/${cid}`)).expect(404);
  await send(b, cid, "steal").expect(404);
  assert.equal((await b.get("/api/conversations")).body.items.length, 0);
});
test("upload through real OpenAI SDK streams and persists usage", async () => {
  const r = await send(a, cid, "Jelaskan gambar ini", { image }).expect(200);
  assert.match(r.headers["content-type"], /text\/event-stream/);
  assert.equal(r.headers["x-accel-buffering"], "no");
  const e = events(r.text);
  assert.deepEqual(
    e.map((x) => x.event),
    ["meta", "delta", "delta", "delta", "done"],
  );
  imageId = e[0].data.userMessage.images[0].id;
  const call = f.provider.calls.at(-1);
  assert.equal(call.model, "test-vision");
  assert.equal(call.store, false);
  assert.equal(call.max_completion_tokens, 1200);
  assert.ok(JSON.stringify(call).includes("data:image/webp;base64,"));
  const d = (await a.get(`/api/conversations/${cid}`)).body;
  assert.equal(d.messages.length, 2);
  assert.equal(d.messages[1].status, "completed");
  assert.equal(d.processing, false);
  const m = await f.db.message.findFirst({ where: { role: "assistant" } });
  assert.equal(m.promptTokens, 100);
  assert.equal(m.completionTokens, 20);
});
test("private normalized images survive app recreation", async () => {
  const r = await a.get(`/api/images/${imageId}`).expect(200);
  assert.equal((await sharp(r.body).metadata()).format, "webp");
  assert.match(r.headers["cache-control"], /no-store/);
  await b.get(`/api/images/${imageId}`).expect(404);
  await request(f.app).get(`/api/images/${imageId}`).expect(401);
  const app = createApp({
    db: f.db,
    config: f.config,
    ai: createOpenAIService(f.config),
  });
  await request(app)
    .get(`/api/images/${imageId}`)
    .set("Cookie", cookie)
    .expect(200);
});
test("follow-up retains image and allows second image", async () => {
  await send(a, cid, "Apa cirinya?").expect(200);
  assert.ok(
    JSON.stringify(f.provider.calls.at(-1)).includes("Jelaskan gambar ini"),
  );
  await send(a, cid, "Bandingkan gambar", { image }).expect(200);
  assert.equal(await f.db.imageAsset.count(), 2);
  assert.equal(
    JSON.stringify(f.provider.calls.at(-1)).split("data:image/webp;base64,")
      .length - 1,
    2,
  );
});
test("explicit old-image context and cross-conversation image guard", async () => {
  await send(a, cid, "Gambar pertama", { imageIds: [imageId] }).expect(200);
  assert.equal(
    JSON.stringify(f.provider.calls.at(-1)).split("data:image/webp;base64,")
      .length - 1,
    1,
  );
  const other = await create(b);
  await send(b, other, "leak", { imageIds: [imageId] }).expect(404);
});
test("duplicate request has one AI call", async () => {
  const requestId = randomUUID(),
    n = f.provider.calls.length;
  await send(a, cid, "Pertanyaan unik", { requestId }).expect(200);
  const r = await send(a, cid, "Pertanyaan unik", { requestId }).expect(409);
  assert.equal(r.body.error.code, "DUPLICATE_REQUEST");
  assert.equal(f.provider.calls.length, n + 1);
});
test("fake corrupt oversized file and empty message rejected", async () => {
  const id = await create(b);
  await send(b, id, "fake", {
    image: Buffer.from("<script>bad</script>"),
  }).expect(400);
  await send(b, id, "large", {
    image: Buffer.alloc(5 * 1024 * 1024 + 1),
  }).expect(413);
  await send(b, id, "").expect(400);
  assert.equal(await f.db.message.count({ where: { conversationId: id } }), 0);
});
test("search text, rename and pagination", async () => {
  assert.equal(
    (await a.get("/api/conversations?q=Pertanyaan%20unik")).body.items[0].id,
    cid,
  );
  await mut(a.patch(`/api/conversations/${cid}`))
    .send({ title: "Catatan gambar" })
    .expect(200);
  assert.equal(
    (await a.get("/api/conversations?q=catatan")).body.items[0].title,
    "Catatan gambar",
  );
  assert.equal(
    (await a.get(`/api/conversations/${cid}?before=3`)).body.messages.length,
    2,
  );
  await a.get("/api/conversations?q=" + "a".repeat(101)).expect(400);
});
test("provider error records failed without leaking detail", async () => {
  f.provider.mode = "fail";
  const id = await create(b),
    r = await send(b, id, "gagal").expect(200);
  assert.equal(events(r.text).at(-1).event, "error");
  assert.ok(!r.text.includes("simulated quota"));
  const d = (await b.get(`/api/conversations/${id}`)).body;
  assert.equal(d.messages[1].status, "failed");
  assert.equal(d.processing, false);
  f.provider.mode = "success";
});
test("timeout abort and interrupted status", async () => {
  f.provider.mode = "timeout";
  const id = await create(b),
    r = await send(b, id, "timeout").expect(200);
  assert.equal(events(r.text).at(-1).data.code, "AI_TIMEOUT");
  assert.equal(
    (await b.get(`/api/conversations/${id}`)).body.messages[1].status,
    "interrupted",
  );
  f.provider.mode = "success";
});
test("lease blocks concurrent send and deletion", async () => {
  const u = await f.db.user.findUnique({
    where: { email: "alice@example.com" },
  });
  const c = await f.db.conversation.create({
    data: {
      userId: u.id,
      processingToken: randomUUID(),
      processingUntil: new Date(Date.now() + 10000),
    },
  });
  await send(a, c.id, "busy").expect(409);
  await mut(a.delete(`/api/conversations/${c.id}`)).expect(409);
});
test("stale lease recovers saved partial", async () => {
  const u = await f.db.user.findUnique({
    where: { email: "alice@example.com" },
  });
  const c = await f.db.conversation.create({
    data: {
      userId: u.id,
      processingToken: randomUUID(),
      processingUntil: new Date(0),
      messages: {
        create: {
          sequence: 1,
          role: "assistant",
          status: "streaming",
          content: "partial checkpoint",
        },
      },
    },
  });
  const d = (await a.get(`/api/conversations/${c.id}`)).body;
  assert.equal(d.messages[0].status, "interrupted");
  assert.equal(d.messages[0].content, "partial checkpoint");
});
test("daily quota persists and rejects atomically", async () => {
  const u = await f.db.user.findUnique({
      where: { email: "alice@example.com" },
    }),
    day = new Date().toISOString().slice(0, 10);
  await f.db.dailyUsage.update({
    where: { userId_day: { userId: u.id, day } },
    data: { requests: 60 },
  });
  const r = await send(a, cid, "quota").expect(429);
  assert.equal(r.body.error.code, "DAILY_LIMIT");
  assert.equal(
    (
      await f.db.dailyUsage.findUnique({
        where: { userId_day: { userId: u.id, day } },
      })
    ).requests,
    60,
  );
});
test("delete cascades but legacy remains private", async () => {
  await mut(a.delete(`/api/conversations/${cid}`)).expect(204);
  await a.get(`/api/conversations/${cid}`).expect(404);
  assert.equal(await f.db.message.count({ where: { conversationId: cid } }), 0);
  assert.equal(await f.db.imageAsset.count(), 0);
  assert.equal(await f.db.imagePrediction.count(), 1);
  await a.get("/api/images/history").expect(400);
  await request(f.app).get("/uploads/legacy.jpg").expect(404);
});
test("logout and expired sessions", async () => {
  await mut(a.post("/api/auth/logout")).expect(204);
  await a.get("/api/auth/me").expect(401);
  const u = await f.db.user.findUnique({ where: { email: "bob@example.com" } });
  await f.db.session.updateMany({
    where: { userId: u.id },
    data: { expiresAt: new Date(0) },
  });
  await b.get("/api/auth/me").expect(401);
});
test("SQL and Prisma schema have no drift", async () => {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      "node_modules/prisma/build/index.js",
      "migrate",
      "diff",
      "--from-config-datasource",
      "--to-schema",
      "prisma/schema.prisma",
      "--exit-code",
    ],
    { env: { ...process.env, DATABASE_URL: f.connectionString } },
  );
  assert.match(stdout, /No difference detected/);
});
test("HTTP cancellation aborts upstream and saves partial", async () => {
  const c = request.agent(f.app);
  const reg = await mut(c.post("/api/auth/register"))
    .send({
      name: "Cancel User",
      email: "cancel@example.com",
      password: "local-test-password",
    })
    .expect(201);
  const id = await create(c),
    cookie = reg.headers["set-cookie"][0].split(";")[0];
  f.config.AI_TIMEOUT_MS = 5000;
  f.provider.mode = "slow";
  f.provider.aborted = false;
  const server = f.app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  try {
    const controller = new AbortController(),
      form = new FormData();
    form.append("content", "cancel");
    form.append("requestId", randomUUID());
    form.append("imageIds", "[]");
    const r = await fetch(
      `http://127.0.0.1:${server.address().port}/api/conversations/${id}/messages`,
      {
        method: "POST",
        headers: { Cookie: cookie, "X-Requested-With": "TebakGambar" },
        body: form,
        signal: controller.signal,
      },
    );
    const reader = r.body.getReader();
    let text = "";
    while (!text.includes("event: delta")) {
      const v = await reader.read();
      text += new TextDecoder().decode(v.value);
    }
    controller.abort();
    await reader.cancel().catch(() => {});
    let saved;
    for (let n = 0; n < 30; n++) {
      saved = await f.db.message.findFirst({
        where: { conversationId: id, role: "assistant" },
      });
      if (saved.status === "interrupted") break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(saved.status, "interrupted");
    assert.ok(saved.content.length);
    assert.equal(f.provider.aborted, true);
    assert.equal(
      (await f.db.conversation.findUnique({ where: { id } })).processingToken,
      null,
    );
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    f.provider.mode = "success";
    f.config.AI_TIMEOUT_MS = 1000;
  }
});
test("partial upstream disconnect is never completed", async () => {
  const c = request.agent(f.app);
  await mut(c.post("/api/auth/login"))
    .send({ email: "cancel@example.com", password: "local-test-password" })
    .expect(200);
  const id = await create(c);
  f.provider.mode = "partial";
  const r = await send(c, id, "partial").expect(200);
  assert.equal(events(r.text).at(-1).event, "error");
  const d = (await c.get(`/api/conversations/${id}`)).body;
  assert.equal(d.messages[1].status, "interrupted");
  assert.ok(d.messages[1].content.length);
  f.provider.mode = "success";
});
test("per-user rate limit active", async () => {
  const c = request.agent(f.app);
  await mut(c.post("/api/auth/login"))
    .send({ email: "cancel@example.com", password: "local-test-password" })
    .expect(200);
  const id = await create(c),
    u = await f.db.user.findUnique({ where: { email: "cancel@example.com" } }),
    day = new Date().toISOString().slice(0, 10);
  await f.db.dailyUsage.upsert({
    where: { userId_day: { userId: u.id, day } },
    create: { userId: u.id, day, requests: 60 },
    update: { requests: 60 },
  });
  let r;
  for (let n = 0; n < 11; n++) r = await send(c, id, "limited");
  assert.equal(r.status, 429);
  assert.equal(r.body.error.code, "RATE_LIMIT");
});
test("simultaneous database transactions acquire one lease and charge once", async () => {
  const u = await f.db.user.create({
    data: {
      name: "Race",
      email: "race@example.com",
      passwordHash: "not-a-login-fixture",
    },
  });
  const service = createConversationService(f.db, f.config),
    c = await service.create(u.id);
  const r = await Promise.allSettled(
    [1, 2].map(() =>
      service.begin(
        u.id,
        c.id,
        { content: "race", requestId: randomUUID(), imageIds: [] },
        null,
      ),
    ),
  );
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(
    r.find((x) => x.status === "rejected").reason.code,
    "CONVERSATION_BUSY",
  );
  assert.equal(
    await f.db.message.count({ where: { conversationId: c.id } }),
    2,
  );
  assert.equal(
    (await f.db.dailyUsage.findFirst({ where: { userId: u.id } })).requests,
    1,
  );
});
