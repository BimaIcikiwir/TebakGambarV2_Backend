import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { buildContext } from "../src/services/contextService.js";
import { normalizeImage } from "../src/services/imageService.js";
import { readConfig } from "../src/config/env.js";
const config = { AI_CONTEXT_CHARS: 1000, AI_IMAGE_DETAIL: "auto" };
test("context bounds text and omits partial/orphan assistant", () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({
    role: i % 2 ? "assistant" : "user",
    status: "completed",
    content: "x".repeat(101),
  }));
  rows.push({
    role: "assistant",
    status: "interrupted",
    content: "SECRET_PARTIAL",
  });
  const out = buildContext(rows, [], config);
  assert.equal(out[1].role, "user");
  assert.ok(out.slice(1).reduce((n, m) => n + m.content.length, 0) <= 1000);
  assert.ok(!JSON.stringify(out).includes("SECRET_PARTIAL"));
});
test("image attached once to latest user and labelled", () => {
  const rows = [
    { role: "user", status: "completed", content: "one" },
    { role: "assistant", status: "completed", content: "answer" },
    { role: "user", status: "completed", content: "two" },
  ];
  const out = buildContext(
    rows,
    [{ id: "image-one", mimeType: "image/webp", data: Buffer.from("test") }],
    config,
  );
  assert.equal(typeof out[1].content, "string");
  assert.equal(
    out.at(-1).content.filter((p) => p.type === "image_url").length,
    1,
  );
  assert.match(out.at(-1).content[1].text, /image-one/);
});
test("image decode strips metadata and resizes", async () => {
  const buffer = await sharp({
    create: { width: 3000, height: 1500, channels: 3, background: "white" },
  })
    .jpeg()
    .withMetadata()
    .toBuffer();
  const i = await normalizeImage({ buffer, originalname: "../big.jpg" });
  assert.equal(i.width, 2048);
  assert.equal(i.height, 1024);
  const m = await sharp(i.data).metadata();
  assert.equal(m.exif, undefined);
  assert.equal(m.format, "webp");
});
test("model must be configured and legacy fallback works", () => {
  const e = {
    DATABASE_URL: "postgresql://localhost/test",
    OPENAI_API_KEY: "test",
  };
  assert.throws(() => readConfig(e));
  assert.equal(readConfig({ ...e, OPENAI_VISION_MODEL: "old" }).model, "old");
  assert.equal(
    readConfig({ ...e, OPENAI_MODEL: "new", OPENAI_VISION_MODEL: "old" }).model,
    "new",
  );
});
