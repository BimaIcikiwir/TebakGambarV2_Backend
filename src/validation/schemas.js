import { z } from "zod";
export const uuid = z.string().uuid();
export const registerSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    email: z.string().trim().toLowerCase().email().max(254),
    password: z.string().min(10).max(128),
  })
  .strict();
export const loginSchema = registerSchema.omit({ name: true });
export const titleSchema = z
  .object({ title: z.string().trim().min(1).max(120) })
  .strict();
export const messageSchema = z
  .object({
    content: z.string().trim().max(6000).default(""),
    requestId: uuid,
    imageIds: z.preprocess(
      (v) => {
        if (v === undefined) return [];
        if (typeof v !== "string") return v;
        try {
          return JSON.parse(v);
        } catch {
          return null;
        }
      },
      z
        .array(uuid)
        .max(2)
        .refine((a) => new Set(a).size === a.length),
    ),
  })
  .strict();
export const listSchema = z.object({
  q: z.string().trim().max(100).default(""),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
});
export const pageSchema = z.object({
  before: z.coerce.number().int().positive().optional(),
});
