"use server";

import { createClient } from "@/lib/supabase/server";
import { FILES_BUCKET, filePathFor, maxBytesFor, sizeLabel } from "@/lib/files";
import { getClaims } from "@/lib/auth";

/** Where a website photo (hero, about, gallery, logo) is uploaded: the business's own folder. */
export async function siteImageTarget(businessId: string, name: string, size: number, mime: string): Promise<{ path: string; url: string } | { error: string }> {
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const { data: m } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", (claims?.claims.sub as string) ?? "").maybeSingle();
  if (!m || !["owner", "admin"].includes(m.role)) return { error: "Only owners and admins can change the website." };
  if (!/^image\//.test(mime)) return { error: "Pick a photo." };
  const limit = maxBytesFor(mime);
  if (!(size > 0) || size > limit) return { error: `Photos can be up to ${sizeLabel(limit)}.` };
  const path = filePathFor(businessId, "site", String(name ?? "photo").slice(0, 120));
  const { data, error } = await supabase.storage.from(FILES_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { error: "Couldn’t start the upload." };
  return { path, url: data.signedUrl };
}

/**
 * Saves a custom section's rendered HTML (from the sandboxed preview) as its static snapshot, for
 * search engines and first paint. Untrusted: sanitized here; only saved for the section's current
 * version (key), and only by owners and admins (row-level security).
 */
export async function saveSiteSnapshot(businessId: string, sectionId: string, key: string, html: string): Promise<{ ok: boolean }> {
  if (!/^sec_[a-z0-9_]{1,40}$/.test(sectionId) || typeof html !== "string") return { ok: false };
  const supabase = await createClient();
  const { getCurrentBlueprint } = await import("@/server/blueprints");
  const { snapshotKeys } = await import("@/server/siteSnapshots");
  const { sanitizeSnapshot } = await import("@/engine/siteSanitize");
  const bp = await getCurrentBlueprint(supabase, businessId).catch(() => null);
  if (!bp || snapshotKeys(bp)[sectionId] !== key) return { ok: false };
  const clean = sanitizeSnapshot(html);
  if (!clean) return { ok: false };
  const { error } = await supabase.from("site_snapshots").upsert({ business_id: businessId, section_id: sectionId, key, html: clean, updated_at: new Date().toISOString() });
  return { ok: !error };
}
