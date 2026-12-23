import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FILES_BUCKET, filePathFor } from "@/lib/files";
import { imageSize } from "@/engine/imageSize";
import { decodePictureData, MAX_PICTURE_BYTES, nameFromUrl, pictureFileName, pictureType } from "@/lib/pictures";
import type { FileValue } from "@/schema/records";
import type { PictureUpload, PictureUploadResult } from "@/agent/types";

/** The fetcher's own words are about checking websites: say them about pictures. */
const plain = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/can't be checked/g, "can’t be used").replace(/can be checked/g, "can be used");

/**
 * Stores pictures from an AI app (public links, or base64 data) in the business's own folder of
 * record-files, the same bucket and path shape as the app's own uploads
 * (<business>/<folder>/<id>/<name>). Links go through the public-only fetcher: no private, local
 * or cloud-internal address, on every redirect. The bytes must be a JPEG, PNG, WebP, GIF or AVIF.
 * Each result lines up with `items`.
 */
export async function storePictures(db: SupabaseClient, businessId: string, items: PictureUpload[]): Promise<PictureUploadResult[]> {
  const one = async (p: PictureUpload, i: number): Promise<PictureUploadResult> => {
    let bytes: Uint8Array;
    let urlName: string | undefined;
    if (p.data !== undefined) {
      const d = decodePictureData(p.data);
      if ("error" in d) return { error: d.error };
      bytes = d.bytes;
    } else if (p.url) {
      try {
        const { getPublicBytes } = await import("./seoFetch");
        const r = await getPublicBytes(p.url, { maxBytes: MAX_PICTURE_BYTES });
        if (r.status !== 200) return { error: `The link answered ${r.status}${r.status === 401 || r.status === 403 ? " (it needs a sign-in: use a public link)" : ""}.` };
        if (r.cut) return { error: `The picture is over ${Math.round(MAX_PICTURE_BYTES / 1024 / 1024)} MB.` };
        bytes = new Uint8Array(r.bytes);
        if (/html/i.test(r.type ?? "") && !pictureType(bytes)) return { error: "That link opens a web page, not a picture: use the picture’s own address (for a shared Drive or Dropbox file, its direct download link)." };
        urlName = nameFromUrl(r.finalUrl);
      } catch (e) {
        return { error: `The picture couldn’t be fetched: ${plain(e)}` };
      }
    } else return { error: "Give the picture’s url or its data." };
    const mime = pictureType(bytes);
    if (!mime) return { error: "That isn’t a picture Tailor Waves can show (JPEG, PNG, WebP, GIF or AVIF)." };
    const name = pictureFileName(p.name, urlName, i, mime);
    const path = filePathFor(businessId, p.folder, name);
    const { error } = await db.storage.from(FILES_BUCKET).upload(path, bytes, { contentType: mime });
    if (error) return { error: `It couldn’t be saved: ${error.message}` };
    const size = imageSize(bytes);
    const file: FileValue = { path, name, size: bytes.length, mime, ...(size ? { width: size.width, height: size.height } : {}) };
    return { file };
  };
  // A few at a time, like the old-website copy: some hosts turn away a burst.
  const out: PictureUploadResult[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, items.length) }, async () => {
      while (next < items.length) {
        const k = next++;
        out[k] = await one(items[k], k).catch((e) => ({ error: `It couldn’t be saved: ${plain(e)}` }));
      }
    }),
  );
  return out;
}
