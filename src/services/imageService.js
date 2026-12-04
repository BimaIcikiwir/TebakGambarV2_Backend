import sharp from "sharp";
import { AppError, notFound } from "../utils/errors.js";
export const imageMeta = {
  id: true,
  name: true,
  mimeType: true,
  byteSize: true,
  width: true,
  height: true,
  createdAt: true,
};
export async function normalizeImage(file) {
  if (!file) return null;
  try {
    const src = sharp(file.buffer, {
        limitInputPixels: 25000000,
        failOn: "error",
      }),
      meta = await src.metadata();
    if (
      !["jpeg", "png", "webp"].includes(meta.format) ||
      (meta.pages || 1) !== 1
    )
      throw Error("format");
    const { data, info } = await src
      .rotate()
      .resize({
        width: 2048,
        height: 2048,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 85 })
      .toBuffer({ resolveWithObject: true });
    if (data.length > 1500000) throw Error("size");
    return {
      name:
        file.originalname.replace(/[\x00-\x1f\x7f/\\]/g, "_").slice(0, 180) ||
        "gambar",
      mimeType: "image/webp",
      byteSize: data.length,
      width: info.width,
      height: info.height,
      data,
    };
  } catch {
    throw new AppError(
      400,
      "INVALID_IMAGE",
      "Gambar rusak, terlalu besar, atau format tidak didukung. Gunakan gambar statis PNG/JPEG/WebP hingga 25 megapiksel.",
    );
  }
}
export function createImageService(db) {
  return {
    async get(userId, id) {
      const image = await db.imageAsset.findFirst({
        where: { id, message: { conversation: { userId } } },
      });
      if (!image) throw notFound();
      return image;
    },
  };
}
