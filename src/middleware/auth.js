import { asyncRoute, AppError } from "../utils/errors.js";
export const requireAuth = (auth, config) =>
  asyncRoute(async (req, res, next) => {
    const s = await auth.authenticate(req.cookies[config.cookieName]);
    if (!s)
      throw new AppError(
        401,
        "UNAUTHENTICATED",
        "Sesi berakhir. Silakan masuk kembali.",
      );
    req.user = s.user;
    req.sessionId = s.sessionId;
    next();
  });
