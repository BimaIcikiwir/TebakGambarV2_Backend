export const imageToBase64DataUri = (image) =>
  `data:${image.mimeType};base64,${Buffer.from(image.data).toString("base64")}`;
