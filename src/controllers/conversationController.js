import {
  uuid,
  listSchema,
  pageSchema,
  titleSchema,
  messageSchema,
} from "../validation/schemas.js";
import { normalizeImage } from "../services/imageService.js";
import { AppError } from "../utils/errors.js";
import { startSSE, sendSSE } from "../utils/sse.js";
export function createConversationController(service, context, ai, config) {
  return {
    list: async (req, res) =>
      res.json(await service.list(req.user.id, listSchema.parse(req.query))),
    create: async (req, res) =>
      res.status(201).json({ conversation: await service.create(req.user.id) }),
    detail: async (req, res) =>
      res.json(
        await service.detail(
          req.user.id,
          uuid.parse(req.params.id),
          pageSchema.parse(req.query).before,
        ),
      ),
    rename: async (req, res) =>
      res.json({
        conversation: await service.rename(
          req.user.id,
          uuid.parse(req.params.id),
          titleSchema.parse(req.body).title,
        ),
      }),
    remove: async (req, res) => {
      await service.remove(req.user.id, uuid.parse(req.params.id));
      res.status(204).end();
    },
    stream: async (req, res) => {
      const id = uuid.parse(req.params.id),
        input = messageSchema.parse(req.body);
      if (!input.content && !req.file && !input.imageIds.length)
        throw new AppError(
          400,
          "EMPTY_MESSAGE",
          "Tulis pertanyaan atau unggah gambar.",
        );
      await service.owned(req.user.id, id);
      const image = await normalizeImage(req.file),
        turn = await service.begin(req.user.id, id, input, image),
        abort = new AbortController();
      let timedOut = false,
        content = "",
        usage,
        finishReason,
        lastSaved = Date.now();
      const onClose = () => {
        if (!res.writableEnded) abort.abort();
      };
      res.once("close", onClose);
      const timeout = setTimeout(() => {
        timedOut = true;
        abort.abort();
      }, config.AI_TIMEOUT_MS);
      startSSE(res);
      const heartbeat = setInterval(() => {
        if (!res.destroyed && !res.writableNeedDrain)
          res.write(": heartbeat\n\n");
      }, 15000);
      try {
        if (res.destroyed) abort.abort();
        await sendSSE(res, "meta", {
          conversation: turn.conversation,
          userMessage: turn.userMessage,
          assistant: turn.assistant,
        });
        const messages = await context.load(
          req.user.id,
          id,
          turn.contextImageIds,
        );
        for await (const e of ai.stream(messages, abort.signal)) {
          if (abort.signal.aborted) throw Error("Aborted");
          if (e.type === "delta") {
            content += e.text;
            if (content.length > 64000) {
              abort.abort();
              throw Error("Output limit");
            }
            await sendSSE(res, "delta", { text: e.text });
            if (Date.now() - lastSaved >= 1500) {
              await service.checkpoint(
                id,
                turn.lease,
                turn.assistant.id,
                content,
              );
              lastSaved = Date.now();
            }
          } else if (e.type === "usage") usage = e.usage;
          else if (e.type === "finish") finishReason = e.reason;
        }
        if (abort.signal.aborted || !finishReason || !content.trim())
          throw Error("Incomplete stream");
        const status = finishReason === "stop" ? "completed" : "interrupted";
        await service.finish(
          id,
          turn.lease,
          turn.assistant.id,
          content,
          status,
          usage,
          finishReason,
        );
        await sendSSE(res, "done", {
          messageId: turn.assistant.id,
          status,
          finishReason,
        });
      } catch (err) {
        const status =
          content || abort.signal.aborted ? "interrupted" : "failed";
        try {
          await service.finish(
            id,
            turn.lease,
            turn.assistant.id,
            content,
            status,
            usage,
            finishReason,
          );
        } catch {
          console.error(
            JSON.stringify({
              event: "stream_persist_failed",
              requestId: req.requestId,
            }),
          );
        }
        console.error(
          JSON.stringify({
            event: "stream_failed",
            requestId: req.requestId,
            providerStatus: err.status,
            timedOut,
          }),
        );
        await sendSSE(res, "error", {
          code: timedOut ? "AI_TIMEOUT" : "AI_STREAM_FAILED",
          message: timedOut
            ? "Waktu respons habis. Pesan dan bagian jawaban yang diterima tersimpan."
            : "Jawaban belum selesai. Pesan tersimpan; periksa koneksi atau coba pertanyaan lanjutan.",
          status,
        });
      } finally {
        clearTimeout(timeout);
        clearInterval(heartbeat);
        res.off("close", onClose);
        if (!res.writableEnded) res.end();
      }
    },
  };
}
