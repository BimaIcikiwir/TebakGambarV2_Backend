import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { randomUUID } from "node:crypto";
import { csrf, limiter } from "./middleware/security.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { requireAuth } from "./middleware/auth.js";
import { AppError } from "./utils/errors.js";
import { createAuthService } from "./services/authService.js";
import { createConversationService } from "./services/conversationService.js";
import { createImageService } from "./services/imageService.js";
import { createContextService } from "./services/contextService.js";
import { createAuthController } from "./controllers/authController.js";
import { createConversationController } from "./controllers/conversationController.js";
import { createImageController } from "./controllers/imageController.js";
import { authRoutes } from "./routes/authRoutes.js";
import { conversationRoutes } from "./routes/conversationRoutes.js";
import { imageRoutes } from "./routes/imageRoutes.js";
export function createApp({ db, config, ai }) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.TRUST_PROXY);
  app.use((req, res, next) => {
    req.requestId = randomUUID();
    res.set("X-Request-Id", req.requestId);
    next();
  });
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(
    cors({
      origin(origin, cb) {
        cb(
          origin && !config.origins.includes(origin)
            ? new AppError(403, "CORS_REJECTED", "Origin tidak diizinkan.")
            : null,
          true,
        );
      },
      credentials: true,
      allowedHeaders: ["Content-Type", "X-Requested-With"],
      methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    }),
  );
  app.get("/health", (req, res) =>
    res.json({ status: "ok", service: "TebakGambar" }),
  );
  app.use(
    "/api",
    limiter(200),
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      next();
    },
    csrf(config),
  );
  app.use(express.json({ limit: "32kb" }));
  app.use(cookieParser());
  const auth = createAuthService(db, config),
    service = createConversationService(db, config),
    authenticate = requireAuth(auth, config);
  app.use(
    "/api/auth",
    authRoutes(createAuthController(auth, config), authenticate),
  );
  app.use(
    "/api/conversations",
    authenticate,
    conversationRoutes(
      createConversationController(
        service,
        createContextService(db, config),
        ai,
        config,
      ),
      service,
    ),
  );
  app.use(
    "/api/images",
    authenticate,
    imageRoutes(createImageController(createImageService(db))),
  );
  app.use((req, res) =>
    res
      .status(404)
      .json({
        error: { code: "NOT_FOUND", message: "Endpoint tidak ditemukan." },
      }),
  );
  app.use(errorHandler);
  return app;
}
