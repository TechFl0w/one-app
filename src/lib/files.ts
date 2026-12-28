/**
 * Files attached to records (file fields). Stored in a private Supabase Storage bucket under the
 * business's own folder, so storage policies can check membership from the path alone:
 *   <business id>/<table id>/<random id>/<file name>
 * A record only ever points at a file in its own business's folder.
 */
export const FILES_BUCKET = "record-files";
/** Photos are shrunk in the browser first, so this is rarely reached; other files (PDFs…). */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** Videos straight from a phone. Also the bucket's limit (migration record_media). */
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
export const maxBytesFor = (mime: string | undefined) => (mime?.startsWith("video/") ? MAX_VIDEO_BYTES : MAX_FILE_BYTES);
/**
 * Videos sent straight to storage with an upload link (an AI app with a shell, curl): a finished
 * video for YouTube can be far bigger than a phone clip. Also the bucket's limit (migration
 * agent_upload_links). The browser keeps MAX_VIDEO_BYTES.
 */
export const MAX_STORED_VIDEO_BYTES = 2 * 1024 * 1024 * 1024;
export const sizeLabel = (bytes: number) => (bytes >= 1024 * 1024 * 1024 ? `${Math.round((bytes / 1024 / 1024 / 1024) * 10) / 10} GB` : bytes >= 1024 * 1024 ? `${Math.round(bytes / 1024 / 1024)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** Keeps a readable name but only characters that are safe in a storage path. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base.normalize("NFKD").replace(/[^\w.\- ]+/g, "").replace(/\s+/g, "-").replace(/^[.\-]+/, "").slice(-120);
  return clean || "file";
}

export function filePathFor(businessId: string, tableId: string, name: string, id: string = crypto.randomUUID()): string {
  return `${businessId}/${tableId}/${id}/${safeFileName(name)}`;
}

/** True only for a path inside this business's folder (no tricks with "..", empty parts or slashes). */
export function isBusinessFilePath(businessId: string, path: string): boolean {
  const parts = path.split("/");
  return parts.length === 4 && parts[0] === businessId && parts.every((p) => p.length > 0 && p !== "." && p !== "..");
}

export const isImageFile = (f: { mime?: string; name?: string } | null | undefined) =>
  !!f && (f.mime?.startsWith("image/") || /\.(png|jpe?g|gif|webp|avif|heic|heif)$/i.test(f.name ?? ""));
export const isVideoFile = (f: { mime?: string; name?: string } | null | undefined) =>
  !!f && (f.mime?.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(f.name ?? ""));
/** Photos and videos: what shows as a picture. */
export const isMediaFile = (f: { mime?: string; name?: string } | null | undefined) => isImageFile(f) || isVideoFile(f);
