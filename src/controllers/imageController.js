import { uuid } from "../validation/schemas.js";
export const createImageController = (service) => ({
  get: async (req, res) => {
    const i = await service.get(req.user.id, uuid.parse(req.params.id));
    res.set({
      "Content-Type": i.mimeType,
      "Content-Length": String(i.byteSize),
      "Cache-Control": "private, no-store",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
    });
    res.send(Buffer.from(i.data));
  },
});
