/**
 * Getting a photo ready for a post: Instagram takes JPEG only, between 4:5 (tall) and 1.91:1
 * (wide). A photo outside that gets a white border to fit rather than being cropped, so nothing
 * the owner chose is cut off. Facebook gets the same file.
 */

export const IG_MIN_RATIO = 4 / 5;
export const IG_MAX_RATIO = 1.91;
const MAX_EDGE = 1440;

/** The canvas for a w×h photo and where the photo sits on it, after shrinking to MAX_EDGE and padding. */
export function socialPhotoBox(w: number, h: number): { width: number; height: number; x: number; y: number; drawW: number; drawH: number } {
  const scale = Math.min(1, MAX_EDGE / Math.max(w, h));
  const drawW = Math.max(1, Math.round(w * scale));
  const drawH = Math.max(1, Math.round(h * scale));
  const ratio = drawW / drawH;
  let width = drawW;
  let height = drawH;
  if (ratio < IG_MIN_RATIO) width = Math.ceil(drawH * IG_MIN_RATIO);
  else if (ratio > IG_MAX_RATIO) height = Math.ceil(drawW / IG_MAX_RATIO);
  return { width, height, x: Math.round((width - drawW) / 2), y: Math.round((height - drawH) / 2), drawW, drawH };
}

/** In the browser: the picked photo as a JPEG that both Facebook and Instagram take. */
export async function prepareSocialPhoto(file: Blob, name: string): Promise<File> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const b = socialPhotoBox(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = b.width;
  canvas.height = b.height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, b.width, b.height);
  ctx.drawImage(bitmap, b.x, b.y, b.drawW, b.drawH);
  bitmap.close();
  const jpeg = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.88));
  if (!jpeg) throw new Error("Couldn’t read that photo");
  return new File([jpeg], `${name.replace(/\.[a-z0-9]+$/i, "") || "photo"}.jpg`, { type: "image/jpeg" });
}
