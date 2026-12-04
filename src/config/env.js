import "dotenv/config";
import { z } from "zod";
const int = (def, min, max) =>
  z.coerce.number().int().min(min).max(max).default(def);
export function readConfig(input = process.env) {
  const e = z
    .object({
      NODE_ENV: z
        .enum(["development", "test", "production"])
        .default("development"),
      PORT: int(3000, 1, 65535),
      DATABASE_URL: z.string().min(1),
      OPENAI_API_KEY: z.string().min(1),
      OPENAI_MODEL: z.string().optional(),
      OPENAI_VISION_MODEL: z.string().optional(),
      CORS_ORIGINS: z
        .string()
        .default(
          "http://localhost:5173,http://localhost:3000,https://projects.tebakgambar.ariabimadarmawan.my.id,https://tebak-gambar-frontend.vercel.app",
        ),
      COOKIE_SAME_SITE: z.enum(["lax", "strict", "none"]).default("lax"),
      SESSION_DAYS: int(7, 1, 30),
      TRUST_PROXY: int(0, 0, 2),
      AI_DAILY_LIMIT: int(60, 1, 1000),
      AI_MAX_OUTPUT_TOKENS: int(1200, 128, 8000),
      AI_CONTEXT_CHARS: int(24000, 8000, 64000),
      AI_CONTEXT_MESSAGES: int(20, 2, 40),
      AI_IMAGE_DETAIL: z.enum(["auto", "low", "high"]).default("auto"),
      AI_TIMEOUT_MS: int(90000, 1000, 120000),
      USER_STORAGE_MB: int(50, 1, 500),
    })
    .parse(input);
  const model = e.OPENAI_MODEL?.trim() || e.OPENAI_VISION_MODEL?.trim();
  if (!model)
    throw Error(
      "Isi OPENAI_MODEL dengan model vision yang tersedia di akun OpenAI.",
    );
  if (e.COOKIE_SAME_SITE === "none" && e.NODE_ENV !== "production")
    throw Error("SameSite=None memerlukan HTTPS production.");
  const origins = e.CORS_ORIGINS.split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  for (const origin of origins)
    if (new URL(origin).origin !== origin)
      throw Error("CORS_ORIGINS harus berupa origin tanpa path.");
  return {
    ...e,
    model,
    origins,
    cookieName:
      e.NODE_ENV === "production"
        ? "__Host-tebakgambar"
        : "tebakgambar_session",
  };
}
