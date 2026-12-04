import { registerSchema, loginSchema } from "../validation/schemas.js";
export function createAuthController(auth, config) {
  const cookie = {
    httpOnly: true,
    secure: config.NODE_ENV === "production",
    sameSite: config.COOKIE_SAME_SITE,
    path: "/",
  };
  const respond = (res, r, status) => {
    res.cookie(config.cookieName, r.token, { ...cookie, expires: r.expiresAt });
    res.status(status).json({ user: r.user });
  };
  return {
    register: async (req, res) =>
      respond(res, await auth.register(registerSchema.parse(req.body)), 201),
    login: async (req, res) => {
      const r = await auth.login(loginSchema.parse(req.body));
      await auth.logout(req.cookies[config.cookieName]);
      respond(res, r, 200);
    },
    logout: async (req, res) => {
      await auth.logout(req.cookies[config.cookieName]);
      res.clearCookie(config.cookieName, cookie);
      res.status(204).end();
    },
    me: async (req, res) => res.json({ user: req.user }),
  };
}
