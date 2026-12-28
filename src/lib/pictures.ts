/**
 * Pictures that come in from outside (an AI app's upload_pictures call): what kind of picture the
 * bytes really are, and turning base64 / data: URLs into bytes. The bytes decide the type, never a
 * name or a header, and only plain raster pictures are kept (no SVG: it can carry script).
 */
import { safeFileName } from "./files";

export const PICTURE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };

/** Up to this size from a link (photos from a camera are well under it). */
export const MAX_PICTURE_BYTES = 15 * 1024 * 1024;
/** Sent as data: the AI app's whole request has to stay under the server's request limit (~4.5 MB). */
export const MAX_PICTURE_DATA_BYTES = 4 * 1024 * 1024;

/** The picture's type read from its first bytes; null when it isn't a JPEG, PNG, WebP, GIF or AVIF. */
export function pictureType(b: Uint8Array): string | null {
  const ascii = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && ascii(1, 3) === "PNG" && b[4] === 0x0d && b[5] === 0x0a) return "image/png";
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") return "image/gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") return "image/webp";
  if (ascii(4, 4) === "ftyp" && /^avi[fs]$/.test(ascii(8, 4))) return "image/avif";
  return null;
}

/** Base64 (plain, URL-safe, or a data: URL) to bytes; an error message when it isn't base64 or is too big. */
export function decodePictureData(input: string, max = MAX_PICTURE_DATA_BYTES): { bytes: Uint8Array } | { error: string } {
  let s = input.trim();
  const m = /^data:([^,]*),/i.exec(s);
  if (m) {
    if (!/;base64$/i.test(m[1])) return { error: "The data: URL isn’t base64." };
    s = s.slice(m[0].length);
  }
  s = s.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  if (!s || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) return { error: "The data isn’t base64." };
  if (Math.floor((s.length * 3) / 4) > max + 3) return { error: `The picture is over ${Math.round(max / 1024 / 1024)} MB as data: send it as a link instead.` };
  const bytes = new Uint8Array(Buffer.from(s, "base64"));
  if (bytes.length > max) return { error: `The picture is over ${Math.round(max / 1024 / 1024)} MB as data: send it as a link instead.` };
  return { bytes };
}

/** A tidy file name with the extension that matches the picture's real type. */
export function pictureFileName(given: string | undefined, fromUrl: string | undefined, index: number, mime: string): string {
  const ext = PICTURE_TYPES[mime] ?? "jpg";
  const pick = (given ?? "").trim() || (fromUrl ?? "").trim();
  const base = safeFileName(pick.replace(/\.[a-z0-9]{1,5}$/i, "")).replace(/^file$/, "").slice(0, 80);
  return `${base || `picture-${index + 1}`}.${ext}`;
}

/** The last part of a link's path, decoded ("IMG_0042.jpg"), for a picture's name. */
export function nameFromUrl(url: string): string | undefined {
  try {
    const last = new URL(url).pathname.split("/").filter(Boolean).pop();
    return last ? decodeURIComponent(last) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What a file sent with an upload link really is, read from its first bytes (at least 16): a
 * picture, a video (MP4 / MOV / M4V / WebM) or a PDF. Null for anything else.
 */
export function uploadedFileType(b: Uint8Array): { mime: string; kind: "picture" | "video" | "pdf" } | null {
  const pic = pictureType(b);
  if (pic) return { mime: pic, kind: "picture" };
  if (b.length < 12) return null;
  const ascii = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
  if (ascii(4, 4) === "ftyp") {
    const brand = ascii(8, 4);
    if (/^(heic|heix|heim|heis|hevc|hevx|mif1|msf1)$/.test(brand)) return null; // HEIF stills
    if (brand === "qt  ") return { mime: "video/quicktime", kind: "video" };
    return { mime: "video/mp4", kind: "video" };
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { mime: "video/webm", kind: "video" };
  if (ascii(0, 5) === "%PDF-") return { mime: "application/pdf", kind: "pdf" };
  return null;
}

/** The type a file name promises, for the upload's Content-Type (the bytes decide in the end). */
export function mimeFromName(name: string): string {
  const ext = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toLowerCase() ?? "";
  const map: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", avif: "image/avif", pdf: "application/pdf" };
  return map[ext] ?? "application/octet-stream";
}
