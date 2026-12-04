import { Router } from "express";
import { asyncRoute } from "../utils/errors.js";
import { limiter } from "../middleware/security.js";
export function authRoutes(c, authenticate) {
  const r = Router(),
    limit = limiter(15, 15 * 60000);
  r.post("/register", limit, asyncRoute(c.register));
  r.post("/login", limit, asyncRoute(c.login));
  r.post("/logout", asyncRoute(c.logout));
  r.get("/me", authenticate, asyncRoute(c.me));
  return r;
}
