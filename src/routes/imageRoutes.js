import { Router } from "express";
import { asyncRoute } from "../utils/errors.js";
export function imageRoutes(c) {
  const r = Router();
  r.get("/:id", asyncRoute(c.get));
  return r;
}
