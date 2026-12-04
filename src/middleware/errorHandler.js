import { ZodError } from "zod";
import multer from "multer";
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  let status = err.status || 500,
    code = err.code || "INTERNAL_ERROR",
    message =
      status < 500 ? err.message : "Server mengalami masalah. Coba lagi nanti.";
  if (err instanceof ZodError) {
    status = 400;
    code = "VALIDATION_ERROR";
    message = "Input tidak valid. Periksa isian dan batas panjangnya.";
  }
  if (err instanceof multer.MulterError) {
    status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    code = "UPLOAD_ERROR";
    message = "Unggah satu gambar PNG/JPEG/WebP, maksimal 5 MB.";
  }
  if (err.type === "entity.parse.failed") {
    status = 400;
    code = "INVALID_JSON";
    message = "Format JSON tidak valid.";
  }
  if (err.code === "P2002") {
    status = 409;
    code = "CONFLICT";
    message = "Data sudah digunakan atau permintaan telah diproses.";
  }
  if (status >= 500)
    console.error(
      JSON.stringify({
        event: "request_error",
        requestId: req.requestId,
        code: String(err.code || "internal"),
      }),
    );
  res
    .status(status)
    .json({ error: { code, message }, requestId: req.requestId });
}
