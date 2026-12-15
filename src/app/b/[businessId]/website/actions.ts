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

/** Settings › Website › Ads & tracking: the Meta, Google and TikTok ids, and whether visitors are asked first. */
export async function saveTracking(businessId: string, _prev: { ok?: boolean; message?: string }, form: FormData): Promise<{ ok?: boolean; message?: string }> {
  const { parseTracking } = await import("@/engine/tracking");
  const str = (k: string) => String(form.get(k) ?? "").slice(0, 100);
  const parsed = parseTracking({ metaPixel: str("metaPixel"), googleTag: str("googleTag"), googleAdsConversion: str("googleAdsConversion"), tiktokPixel: str("tiktokPixel"), askConsent: form.get("askConsent") === "on" });
  if ("error" in parsed) return { message: parsed.error };
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const { data: m } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", (claims?.claims.sub as string) ?? "").maybeSingle();
  if (!m || !["owner", "admin"].includes(m.role)) return { message: "Only owners and admins can change the website." };
  const { commitChangeSet, getCurrentBlueprint } = await import("@/server/blueprints");
  const bp = await getCurrentBlueprint(supabase, businessId);
  if (!bp.site) return { message: "Make the website first." };
  const { tracking: _old, ...rest } = bp.site;
  void _old;
  const site = parsed.tracking ? { ...rest, tracking: parsed.tracking } : rest;
  if (JSON.stringify(site) === JSON.stringify(bp.site)) return { ok: true, message: "Saved." };
  try {
    await commitChangeSet(supabase, businessId, { baseVersion: bp.version, source: "ui", summary: "Ad tracking", ops: [{ op: "setSite", site }] });
  } catch (e) {
    return { message: e instanceof Error ? e.message : "Couldn’t save." };
  }
  const { revalidatePath } = await import("next/cache");
  revalidatePath(`/b/${businessId}`, "layout");
  return { ok: true, message: "Saved. The tags start on your next visit to the website." };
}

export type DomainResult = { ok?: boolean; message?: string };

async function ownerDb(businessId: string) {
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const { data: m } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", (claims?.claims.sub as string) ?? "").maybeSingle();
  return m && ["owner", "admin"].includes(m.role) ? supabase : null;
}

/** Connects the owner's domain (website on it unless they keep their site elsewhere; landing pages on a subdomain). */
export async function connectDomain(businessId: string, _prev: DomainResult, form: FormData): Promise<DomainResult> {
  const db = await ownerDb(businessId);
  if (!db) return { message: "Only owners and admins can connect a domain." };
  const { connectSiteDomain } = await import("@/server/siteDomain");
  try {
    await connectSiteDomain(db, businessId, { domain: String(form.get("domain") ?? ""), landing: String(form.get("landing") ?? ""), root: form.get("root") === "on", front: String(form.get("front") ?? "") || null });
  } catch (e) {
    return { message: e instanceof Error ? e.message : "Couldn’t connect the domain." };
  }
  const { revalidatePath } = await import("next/cache");
  revalidatePath(`/b/${businessId}`, "layout");
  return { ok: true, message: "Saved. Add the records below at your domain provider." };
}

export async function disconnectDomain(businessId: string): Promise<void> {
  const db = await ownerDb(businessId);
  if (!db) return;
  const { disconnectSiteDomain } = await import("@/server/siteDomain");
  await disconnectSiteDomain(db, businessId);
  const { revalidatePath } = await import("next/cache");
  revalidatePath(`/b/${businessId}`, "layout");
}

/** Stops forwarding an old landing address (links to it stop working). */
export async function stopForwarding(businessId: string, host: string): Promise<void> {
  const db = await ownerDb(businessId);
  if (!db) return;
  const { dropForward } = await import("@/server/siteDomain");
  await dropForward(db, businessId, String(host).toLowerCase());
  const { revalidatePath } = await import("next/cache");
  revalidatePath(`/b/${businessId}`, "layout");
}

/** Sets (or, with null, clears) the website's browser-tab icon. */
export async function saveSiteIcon(businessId: string, icon: { path: string; name: string } | null): Promise<{ ok?: boolean; message?: string }> {
  const db = await ownerDb(businessId);
  if (!db) return { message: "Only owners and admins can change the website." };
  const { commitChangeSet, getCurrentBlueprint } = await import("@/server/blueprints");
  const bp = await getCurrentBlueprint(db, businessId);
  if (!bp.site) return { message: "Make the website first." };
  const { favicon: _old, ...rest } = bp.site;
  void _old;
  const site = icon ? { ...rest, favicon: { path: String(icon.path).slice(0, 500), name: String(icon.name).slice(0, 255) } } : rest;
  try {
    await commitChangeSet(db, businessId, { baseVersion: bp.version, source: "ui", summary: icon ? "Website icon" : "Remove the website icon", ops: [{ op: "setSite", site }] });
  } catch (e) {
    return { message: e instanceof Error ? e.message : "Couldn’t save." };
  }
  const { revalidatePath } = await import("next/cache");
  revalidatePath(`/b/${businessId}`, "layout");
  return { ok: true, message: icon ? "Saved. Browsers may show the old icon for a little while." : "Removed." };
}

/** Website › Library: the shared colours, fonts, corners and button shape (null goes back to the business theme). */
export async function saveSiteStyle(businessId: string, style: unknown): Promise<{ ok?: boolean; message?: string }> {
  const { SiteStyle } = await import("@/schema/blueprint");
  const parsed = style === null ? null : SiteStyle.safeParse(style);
  if (parsed && !parsed.success) return { message: "Check the colours: each is a colour like #2F6FD6." };
  const supabase = await ownerDb(businessId);
  if (!supabase) return { message: "Only owners and admins can change the website." };
  const { commitChangeSet, getCurrentBlueprint } = await import("@/server/blueprints");
  const bp = await getCurrentBlueprint(supabase, businessId);
  if (!bp.site) return { message: "Make the website first." };
  const { style: _old, ...rest } = bp.site;
  void _old;
  const clean = parsed?.data && Object.keys(parsed.data).length ? parsed.data : undefined;
  const site = clean ? { ...rest, style: clean } : rest;
  if (JSON.stringify(site) === JSON.stringify(bp.site)) return { ok: true, message: "Saved." };
  try {
    await commitChangeSet(supabase, businessId, { baseVersion: bp.version, source: "ui", summary: clean ? "Website style" : "Website style back to the app's theme", ops: [{ op: "setSite", site }] });
  } catch (e) {
    return { message: e instanceof Error ? e.message : "Couldn’t save." };
  }
  const { revalidatePath } = await import("next/cache");
  revalidatePath(`/b/${businessId}`, "layout");
  return { ok: true, message: "Saved. Every page that uses the style shows it now." };
}

/**
 * Website › the first step: makes the website from what it's for, the parts picked and a style.
 * No street address needed; one is added only when the owner types it. Owners and admins only.
 */
export async function startWebsite(businessId: string, choice: { kind: string; parts: string[]; style: string; address?: string; phone?: string }): Promise<{ ok?: boolean; message?: string }> {
  const db = await ownerDb(businessId);
  if (!db) return { message: "Only owners and admins can make the website." };
  const { SITE_KINDS, SITE_PARTS, SITE_STYLES, startSite, styleTheme } = await import("@/engine/siteStart");
  const kind = SITE_KINDS.find((k) => k.id === choice.kind)?.id;
  if (!kind) return { message: "Pick what the website is for." };
  const parts = SITE_PARTS.map((p) => p.id).filter((p) => choice.parts?.includes(p));
  const style = SITE_STYLES.find((s) => s.id === choice.style)?.id;
  const address = String(choice.address ?? "").trim().slice(0, 300);
  const phone = String(choice.phone ?? "").trim().slice(0, 40);
  const { commitChangeSet, getCurrentBlueprint } = await import("@/server/blueprints");
  const bp = await getCurrentBlueprint(db, businessId);
  if (bp.site) return { ok: true };
  // Only what was typed and differs; an empty box never clears what's already saved.
  const details = { ...(address && address !== bp.business.address ? { address } : {}), ...(phone && phone !== bp.business.phone ? { phone } : {}) };
  const business = { ...bp.business, ...details };
  const ops = [
    ...(Object.keys(details).length ? [{ op: "updateBusiness" as const, business: details }] : []),
    ...(style ? [{ op: "setTheme" as const, theme: styleTheme(style, bp.theme) }] : []),
    { op: "setSite" as const, site: startSite({ ...bp, business }, kind, parts) },
  ];
  try {
    await commitChangeSet(db, businessId, { baseVersion: bp.version, source: "ui", summary: "Make the website", ops });
  } catch (e) {
    return { message: e instanceof Error ? e.message : "Couldn’t make the website." };
  }
  const { revalidatePath } = await import("next/cache");
  revalidatePath(`/b/${businessId}`, "layout");
  return { ok: true };
}

/** One page's title and description for search engines and link previews (the home page: pageId ""). */
export async function savePageSearch(businessId: string, pageId: string, form: FormData): Promise<void> {
  const db = await ownerDb(businessId);
  if (!db) return;
  const title = String(form.get("title") ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const description = String(form.get("description") ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  const { commitChangeSet, getCurrentBlueprint } = await import("@/server/blueprints");
  const bp = await getCurrentBlueprint(db, businessId);
  if (!bp.site) return;
  // An empty box clears the description; a page always keeps a title (the home page falls back to the business name).
  const pick = <T extends object>(x: T): T => {
    const next = { ...x } as Record<string, unknown>;
    if (title) next.title = title;
    else if (!pageId) delete next.title;
    if (description) next.description = description;
    else delete next.description;
    return next as T;
  };
  const page = pageId ? bp.site.pages?.find((p) => p.id === pageId) : undefined;
  if (pageId && !page) return;
  const ops = page ? [{ op: "putSitePage" as const, page: pick(page) }] : [{ op: "setSite" as const, site: pick(bp.site) }];
  if (JSON.stringify(ops[0]) === JSON.stringify(page ? { op: "putSitePage", page } : { op: "setSite", site: bp.site })) return;
  await commitChangeSet(db, businessId, { baseVersion: bp.version, source: "ui", summary: `Search title for ${page ? page.title : "the home page"}`, ops });
  const { revalidatePath } = await import("next/cache");
  revalidatePath(`/b/${businessId}`, "layout");
}
