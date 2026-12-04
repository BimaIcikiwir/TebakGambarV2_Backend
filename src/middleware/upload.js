import multer from "multer";
import { AppError } from "../utils/errors.js";
export default multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
    fields: 3,
    parts: 4,
    fieldSize: 30000,
  },
  fileFilter(req, file, cb) {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.mimetype))
      return cb(
        new AppError(
          400,
          "INVALID_IMAGE",
          "Gunakan gambar PNG, JPEG, atau WebP.",
        ),
      );
    cb(null, true);
  },
});
