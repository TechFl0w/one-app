import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FILES_BUCKET, filePathFor, isBusinessFilePath } from "@/lib/files";

/** Supabase's signed upload links last 2 hours; said a little shorter so nobody cuts it close. */
const LINK_HOURS = 2;

/**
 * A one-time signed link that lets an AI app (or any shell: curl -T) PUT one file straight into
 * the business's own folder of record-files: <business>/<folder>/<id>/<name>. The bucket's size
 * limit still applies to the upload; finish_upload checks what arrived before anything uses it.
 */
export async function createUploadLink(db: SupabaseClient, businessId: string, input: { folder: string; name: string }) {
  const path = filePathFor(businessId, input.folder, input.name);
  const { data, error } = await db.storage.from(FILES_BUCKET).createSignedUploadUrl(path);
  if (error || !data?.signedUrl) throw new Error(`The upload link couldn’t be made: ${error?.message ?? "no link"}`);
  return { path, url: data.signedUrl, expiresAt: new Date(Date.now() + LINK_HOURS * 3600_000 - 5 * 60_000).toISOString() };
}

/** What arrived at an upload link's path: its stored size and its first bytes (to tell its real type). */
export async function readUploaded(db: SupabaseClient, businessId: string, path: string): Promise<{ size: number; head: Uint8Array } | null> {
  if (!isBusinessFilePath(businessId, path)) return null;
  const parts = path.split("/");
  const { data: listed } = await db.storage.from(FILES_BUCKET).list(parts.slice(0, 3).join("/"), { search: parts[3], limit: 5 });
  const stored = listed?.find((f) => f.name === parts[3]) as { metadata?: { size?: number } } | undefined;
  const size = Number(stored?.metadata?.size ?? 0);
  if (!stored || !size) return null;
  const { data: signed } = await db.storage.from(FILES_BUCKET).createSignedUrl(path, 300);
  if (!signed?.signedUrl) return null;
  const r = await fetch(signed.signedUrl, { headers: { range: "bytes=0-63" } });
  if (!r.ok) return null;
  return { size, head: new Uint8Array(await r.arrayBuffer()).subarray(0, 64) };
}

export async function discardUploaded(db: SupabaseClient, businessId: string, path: string) {
  if (!isBusinessFilePath(businessId, path)) return;
  await db.storage.from(FILES_BUCKET).remove([path]);
}
