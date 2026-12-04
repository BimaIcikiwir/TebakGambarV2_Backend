import {
  randomBytes,
  scrypt as sc,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { promisify } from "node:util";
import { AppError } from "../utils/errors.js";
const scrypt = promisify(sc),
  options = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const hashToken = (t) => createHash("sha256").update(t).digest("hex");
export async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const key = await scrypt(password, salt, 64, options);
  return `scrypt$${salt}$${key.toString("hex")}`;
}
async function verifyPassword(password, stored) {
  const [, salt, hex] = stored.split("$");
  const key = await scrypt(password, salt, 64, options),
    expected = Buffer.from(hex, "hex");
  return expected.length === key.length && timingSafeEqual(key, expected);
}
export const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email });
export function createAuthService(db, config) {
  const dummyHash = hashPassword(randomBytes(24).toString("hex"));
  async function session(userId) {
    const token = randomBytes(32).toString("hex"),
      expiresAt = new Date(Date.now() + config.SESSION_DAYS * 86400000);
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      await tx.session.deleteMany({
        where: { userId, expiresAt: { lt: new Date() } },
      });
      const old = await tx.session.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        skip: 4,
        select: { id: true },
      });
      if (old.length)
        await tx.session.deleteMany({
          where: { id: { in: old.map((s) => s.id) } },
        });
      await tx.session.create({
        data: { userId, tokenHash: hashToken(token), expiresAt },
      });
    });
    return { token, expiresAt };
  }
  return {
    async register(input) {
      const passwordHash = await hashPassword(input.password);
      const user = await db.user.create({
        data: { name: input.name, email: input.email, passwordHash },
      });
      return { user: publicUser(user), ...(await session(user.id)) };
    },
    async login(input) {
      const user = await db.user.findUnique({ where: { email: input.email } });
      const valid = await verifyPassword(
        input.password,
        user?.passwordHash || (await dummyHash),
      );
      if (!user || !valid)
        throw new AppError(
          401,
          "INVALID_CREDENTIALS",
          "Email atau kata sandi salah.",
        );
      return { user: publicUser(user), ...(await session(user.id)) };
    },
    async authenticate(token) {
      if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
      const s = await db.session.findUnique({
        where: { tokenHash: hashToken(token) },
        include: { user: true },
      });
      if (!s || s.expiresAt <= new Date()) return null;
      return { user: publicUser(s.user), sessionId: s.id };
    },
    async logout(token) {
      if (token)
        await db.session.deleteMany({ where: { tokenHash: hashToken(token) } });
    },
  };
}
