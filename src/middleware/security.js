import rateLimit from "express-rate-limit";
import { AppError } from "../utils/errors.js";
export function csrf(config) {
  return (req, res, next) => {
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      const origin = req.get("origin");
      if (
        req.get("x-requested-with") !== "TebakGambar" ||
        (origin && !config.origins.includes(origin))
      )
        return next(
          new AppError(
            403,
            "CSRF_REJECTED",
            "Asal permintaan tidak diizinkan.",
          ),
        );
    }
    next();
  };
}
export const limiter = (limit, windowMs = 60000, keyGenerator) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}),
    message: {
      error: {
        code: "RATE_LIMIT",
        message: "Terlalu banyak permintaan. Coba lagi nanti.",
      },
    },
  });
