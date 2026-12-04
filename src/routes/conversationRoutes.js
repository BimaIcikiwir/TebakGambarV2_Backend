import { Router } from "express";
import upload from "../middleware/upload.js";
import { limiter } from "../middleware/security.js";
import { uuid } from "../validation/schemas.js";
import { asyncRoute } from "../utils/errors.js";
export function conversationRoutes(c, service) {
  const r = Router();
  r.get("/", asyncRoute(c.list));
  r.post("/", asyncRoute(c.create));
  r.get("/:id", asyncRoute(c.detail));
  r.patch("/:id", asyncRoute(c.rename));
  r.delete("/:id", asyncRoute(c.remove));
  r.post(
    "/:id/messages",
    limiter(10, 60000, (req) => req.user.id),
    asyncRoute(async (req, res, next) => {
      await service.owned(req.user.id, uuid.parse(req.params.id));
      next();
    }),
    upload.single("image"),
    asyncRoute(c.stream),
  );
  return r;
}
