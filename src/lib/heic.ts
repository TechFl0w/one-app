/**
 * Apple photos (HEIC/HEIF, the iPhone's and Mac's default) → JPEG, in the browser, before upload.
 * Only Safari can show HEIC: a HEIC photo uploaded as-is breaks on the website and in the app for
 * everyone on Chrome, Firefox, Edge or Android. Other files pass through untouched.
 */

const HEIC_MIME = /^image\/hei[cf](-sequence)?$/i;
const HEIC_EXT = /\.hei[cf]$/i;

/** Whether a file is an Apple HEIC/HEIF photo (by type, or by name when the browser gives no type). */
export function isHeicFile(file: { type?: string; name?: string }): boolean {
  return HEIC_MIME.test(file.type ?? "") || HEIC_EXT.test(file.name ?? "");
}

/** The name with a .jpg ending: "IMG_0042.HEIC" → "IMG_0042.jpg". */
export const jpegName = (name: string) => `${name.replace(/\.hei[cf]$/i, "") || "photo"}.jpg`;

/**
 * A HEIC photo as a JPEG File (same name, .jpg); anything else unchanged. Uses the browser's own
 * decoder where it has one (Safari), else a HEIC decoder loaded only when needed.
 */
export async function toWebImage<T extends File>(file: T): Promise<File | T> {
  if (!isHeicFile(file)) return file;
  const jpeg = (await viaBrowser(file).catch(() => null)) ?? (await viaDecoder(file));
  return new File([jpeg], jpegName(file.name), { type: "image/jpeg", lastModified: file.lastModified });
}

async function viaBrowser(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.9));
    if (!blob) throw new Error("no jpeg");
    return blob;
  } finally {
    bitmap.close();
  }
}

async function viaDecoder(file: Blob): Promise<Blob> {
  try {
    const { heicTo } = await import("heic-to/next");
    return await heicTo({ blob: file, type: "image/jpeg", quality: 0.9 });
  } catch {
    throw new Error("Couldn’t read that Apple photo (HEIC). Try exporting it as JPEG.");
  }
}
