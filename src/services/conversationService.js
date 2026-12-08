import { randomUUID } from "node:crypto";
import { AppError, notFound } from "../utils/errors.js";
import { imageMeta } from "./imageService.js";

export const messageSelect = {
  id: true,
  sequence: true,
  role: true,
  content: true,
  status: true,
  createdAt: true,
  contextImageIds: true,
  finishReason: true,
  images: { select: imageMeta },
};

const conversationSelect = {
  id: true,
  title: true,
  createdAt: true,
  updatedAt: true,
};

export function createConversationService(db, config) {
  const owned = async (userId, id, tx = db) => {
    const c = await tx.conversation.findFirst({ where: { id, userId } });
    if (!c) throw notFound();
    return c;
  };

  // Uniform user -> conversation lock order across quota/storage/generation mutations.
  const lockOwner = (tx, userId) =>
    tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;

  return {
    owned,

    async list(userId, { q, offset }) {
      const rows = await db.conversation.findMany({
        where: {
          userId,
          ...(q
            ? {
                OR: [
                  { title: { contains: q, mode: "insensitive" } },
                  {
                    messages: {
                      some: { content: { contains: q, mode: "insensitive" } },
                    },
                  },
                ],
              }
            : {}),
        },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        skip: offset,
        take: 31,
        select: conversationSelect,
      });

      return { items: rows.slice(0, 30), hasMore: rows.length > 30 };
    },

    async create(userId) {
      return db.$transaction(async (tx) => {
        await lockOwner(tx, userId);

        if ((await tx.conversation.count({ where: { userId } })) >= 100)
          throw new AppError(
            409,
            "CONVERSATION_LIMIT",
            "Batas 100 percakapan tercapai. Hapus percakapan yang tidak diperlukan.",
          );

        return tx.conversation.create({
          data: { userId },
          select: conversationSelect,
        });
      });
    },

    async detail(userId, id, before) {
      const c = await owned(userId, id),
        active = c.processingUntil && c.processingUntil > new Date();

      if (!active)
        await db.message.updateMany({
          where: {
            conversationId: id,
            status: "streaming",
            conversation: {
              OR: [
                { processingUntil: null },
                { processingUntil: { lte: new Date() } },
              ],
            },
          },
          data: { status: "interrupted" },
        });

      const rows = await db.message.findMany({
        where: {
          conversationId: id,
          ...(before ? { sequence: { lt: before } } : {}),
        },
        orderBy: { sequence: "desc" },
        take: 51,
        select: messageSelect,
      });

      return {
        conversation: {
          id: c.id,
          title: c.title,
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
        },
        messages: rows.slice(0, 50).reverse(),
        hasMore: rows.length > 50,
        processing: !!active,
      };
    },

    async rename(userId, id, title) {
      const r = await db.conversation.updateMany({
        where: { id, userId },
        data: { title },
      });

      if (!r.count) throw notFound();

      return db.conversation.findFirst({
        where: { id, userId },
        select: conversationSelect,
      });
    },

    async remove(userId, id) {
      await db.$transaction(async (tx) => {
        await lockOwner(tx, userId);
        const c = await owned(userId, id, tx);

        if (c.processingUntil && c.processingUntil > new Date())
          throw new AppError(
            409,
            "CONVERSATION_BUSY",
            "Tunggu jawaban selesai sebelum menghapus percakapan.",
          );

        await tx.conversation.delete({ where: { id } });
      });
    },

    async begin(userId, id, input, image) {
      return db.$transaction(
        async (tx) => {
          await lockOwner(tx, userId);
          const c = await owned(userId, id, tx);

          if (
            await tx.message.findUnique({
              where: {
                conversationId_requestId: {
                  conversationId: id,
                  requestId: input.requestId,
                },
              },
            })
          )
            throw new AppError(
              409,
              "DUPLICATE_REQUEST",
              "Pesan ini sudah tersimpan. Buka ulang percakapan untuk melihat hasilnya.",
            );

          if (c.processingUntil && c.processingUntil > new Date())
            throw new AppError(
              409,
              "CONVERSATION_BUSY",
              "Percakapan sedang menghasilkan jawaban. Tunggu sampai selesai.",
            );

          if (c.nextSequence >= 500)
            throw new AppError(
              409,
              "MESSAGE_LIMIT",
              "Percakapan mencapai batas 500 pesan. Mulai percakapan baru.",
            );

          const all = await tx.imageAsset.findMany({
            where: { message: { conversationId: id } },
            orderBy: { createdAt: "desc" },
            select: { id: true },
          });

          if (image && all.length >= 12)
            throw new AppError(
              409,
              "IMAGE_LIMIT",
              "Maksimal 12 gambar per percakapan.",
            );

          if (input.imageIds.some((i) => !all.some((a) => a.id === i)))
            throw notFound();

          if (image && input.imageIds.length > 1)
            throw new AppError(
              400,
              "IMAGE_CONTEXT_LIMIT",
              "Gunakan maksimal dua gambar termasuk unggahan baru.",
            );

          if (image) {
            const storage = await tx.imageAsset.aggregate({
              where: { message: { conversation: { userId } } },
              _sum: { byteSize: true },
            });

            if (
              (storage._sum.byteSize || 0) + image.byteSize >
              config.USER_STORAGE_MB * 1024 * 1024
            )
              throw new AppError(
                413,
                "STORAGE_LIMIT",
                "Penyimpanan gambar penuh. Hapus percakapan yang tidak diperlukan.",
              );
          }

          const day = new Date().toISOString().slice(0, 10);

          const usage = await tx.dailyUsage.upsert({
            where: { userId_day: { userId, day } },
            create: { userId, day, requests: 1 },
            update: { requests: { increment: 1 } },
          });

          if (usage.requests > config.AI_DAILY_LIMIT)
            throw new AppError(
              429,
              "DAILY_LIMIT",
              "Batas penggunaan AI hari ini tercapai. Reset 00:00 UTC / 07:00 WIB.",
            );

          await tx.dailyUsage.deleteMany({
            where: {
              userId,
              day: {
                lt: new Date(Date.now() - 30 * 86400000)
                  .toISOString()
                  .slice(0, 10),
              },
            },
          });

          await tx.message.updateMany({
            where: { conversationId: id, status: "streaming" },
            data: { status: "interrupted" },
          });

          const lease = randomUUID(),
            newImageId = image ? randomUUID() : null;

          let contextImageIds;

          if (input.imageIds.length) {
            // Only an explicit selection includes older images with a new upload.
            contextImageIds = [
              ...input.imageIds,
              ...(newImageId ? [newImageId] : []),
            ];
          } else if (newImageId) {
            contextImageIds = [newImageId];
          } else {
            // Follow-ups keep the last visual focus, including an older image
            // selected through "Bahas gambar ini", without requiring reupload.
            const previous = await tx.message.findFirst({
              where: { conversationId: id, role: "user" },
              orderBy: { sequence: "desc" },
              select: { contextImageIds: true },
            });

            const previousIds = (previous?.contextImageIds || []).filter((id) =>
              all.some((image) => image.id === id),
            );

            contextImageIds = previousIds.length
              ? previousIds.slice(0, 2)
              : all.slice(0, 1).map((image) => image.id);
          }

          const userMessage = await tx.message.create({
            data: {
              conversationId: id,
              sequence: c.nextSequence + 1,
              role: "user",
              content: input.content || "Jelaskan gambar ini.",
              requestId: input.requestId,
              contextImageIds,
              ...(image
                ? { images: { create: { id: newImageId, ...image } } }
                : {}),
            },
            select: messageSelect,
          });

          const assistant = await tx.message.create({
            data: {
              conversationId: id,
              sequence: c.nextSequence + 2,
              role: "assistant",
              status: "streaming",
              model: config.model,
            },
            select: messageSelect,
          });

          const conversation = await tx.conversation.update({
            where: { id },
            data: {
              nextSequence: { increment: 2 },
              processingToken: lease,
              processingUntil: new Date(
                Date.now() + config.AI_TIMEOUT_MS + 30000,
              ),
              ...(c.nextSequence === 0 && c.title === "Percakapan baru"
                ? { title: (input.content || "Mengenal gambar").slice(0, 120) }
                : {}),
            },
            select: conversationSelect,
          });

          return {
            userMessage,
            assistant,
            conversation,
            lease,
            contextImageIds,
          };
        },
        { timeout: 15000 },
      );
    },

    async checkpoint(id, lease, messageId, content) {
      await db.message.updateMany({
        where: {
          id: messageId,
          conversationId: id,
          status: "streaming",
          conversation: { processingToken: lease },
        },
        data: { content },
      });
    },

    async finish(id, lease, messageId, content, status, usage, finishReason) {
      await db.$transaction(async (tx) => {
        const r = await tx.conversation.updateMany({
          where: { id, processingToken: lease },
          data: { processingToken: null, processingUntil: null },
        });

        if (!r.count)
          throw new AppError(
            409,
            "LEASE_LOST",
            "Sesi jawaban telah berakhir. Muat ulang percakapan.",
          );

        await tx.message.update({
          where: { id: messageId },
          data: {
            content,
            status,
            finishReason: finishReason || null,
            promptTokens: usage?.prompt_tokens,
            completionTokens: usage?.completion_tokens,
          },
        });
      });
    },
  };
}