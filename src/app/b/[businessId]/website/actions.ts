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
  if (!bp) return { ok: false };
  // The key covers what the site's lists show now (a fee changed since makes the copy old).
  const { loadSiteLists, siteListsKey } = await import("@/engine/siteLists");
  const { supabaseOwnerBackend } = await import("@/server/ownerBackend");
  const lists = bp.site?.lists?.length ? await loadSiteLists(bp, supabaseOwnerBackend(supabase, businessId)).catch(() => ({})) : {};
  if (snapshotKeys(bp, siteListsKey(lists))[sectionId] !== key) return { ok: false };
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
  return { ok: true, message: bp.site.enabled ? "Saved in the preview. Visitors see it once you publish." : "Saved. Every page that uses the style shows it now." };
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

/**
 * Website › setup › Fill from my records: the AI reads a short summary of the business's own
 * tables, records and picture names and fills the setup (parts, words, lists and photos), within
 * the $2-per-site cap of free setup. Nothing is saved here: the setup shows the result, and Build
 * makes the website from it. Owners and admins only.
 */
export async function fillWebsite(businessId: string): Promise<{ ok: true; fill: import("@/engine/siteFill").SiteFill; urls: Record<string, string> } | { ok: false; message: string }> {
  const db = await ownerDb(businessId);
  if (!db) return { ok: false, message: "Only owners and admins can make the website." };
  const { getCurrentBlueprint } = await import("@/server/blueprints");
  const bp = await getCurrentBlueprint(db, businessId);
  let services: string[] = [];
  if (bp.scheduling) {
    const t = bp.tables.find((x) => x.id === bp.scheduling!.services.table);
    if (t) {
      const { listRecords } = await import("@/server/records");
      const { recordLabel } = await import("@/engine/blockData");
      const rows = await listRecords(db, businessId, { table: t.id, limit: 20 }, bp).catch(() => ({ records: [] }));
      services = rows.records.map((r) => recordLabel(t, r));
    }
  }
  const { fillSiteFromApp } = await import("@/server/siteFill");
  const got = await fillSiteFromApp(db, businessId, bp, services);
  if (!got.ok) return { ok: false, message: got.message };
  const f = got.fill;
  const paths = [f.cover?.path, f.filled.aboutImage?.path, ...f.gallery.map((x) => x.path), ...f.lists.work.map((x) => x.image?.path), ...f.lists.services.map((x) => x.image?.path)];
  const { signPhotos } = await import("@/server/site");
  const urls = await signPhotos(businessId, paths).catch(() => ({}) as Record<string, string>);
  return { ok: true, fill: f, urls };
}

/**
 * Pictures the owner kept from their current website, copied into the website's own folder (so the
 * new site never depends on the old one), with a preview address for each. Lines up with `urls`;
 * null where one couldn't be copied.
 */
export async function copyImportedPhotos(businessId: string, urls: unknown): Promise<({ path: string; name: string; url: string } | null)[] | { error: string }> {
  const db = await ownerDb(businessId);
  if (!db) return { error: "Only owners and admins can change the website." };
  const list = (Array.isArray(urls) ? urls : []).slice(0, 40).map((u) => (typeof u === "string" && /^https?:\/\//i.test(u) ? u.slice(0, 1000) : ""));
  const { copySitePhotos } = await import("@/server/siteImport");
  const valid = list.filter(Boolean);
  const got = await copySitePhotos(db, businessId, valid);
  let n = 0;
  const copied = list.map((u) => (u ? got[n++] : null));
  const { signPhotos } = await import("@/server/site");
  const signed = await signPhotos(businessId, copied.map((x) => x?.path)).catch(() => ({}) as Record<string, string>);
  return copied.map((x) => (x ? { ...x, url: signed[x.path] ?? "" } : null));
}

/**
 * Website › guided setup: builds a whole website from a template, a design and the owner's words,
 * with their real details (services, team, hours, contact) read from the app. A first website is
 * made hidden, ready to look over and publish; for a business that has one, it goes into a draft so
 * visitors keep the live site. Photos must already be uploaded to the business's own folder.
 */
export async function buildWebsite(businessId: string, input: unknown): Promise<{ ok?: boolean; message?: string; draft?: boolean }> {
  const db = await ownerDb(businessId);
  if (!db) return { message: "Only owners and admins can make the website." };
  const { SITE_TEMPLATES, SITE_BACKGROUNDS, SITE_FONT_PAIRS, SITE_CORNERS, buildSite, designTheme, setupDraft } = await import("@/engine/siteTemplates");
  const { SITE_KINDS, SITE_PARTS, readLists } = await import("@/engine/siteStart");
  const { isBusinessFilePath } = await import("@/lib/files");
  const c = (input ?? {}) as Record<string, unknown>;
  const str = (v: unknown, n: number) => (typeof v === "string" ? v : "").slice(0, n);
  const template = SITE_TEMPLATES.find((t) => t.id === c.template)?.id;
  if (!template) return { message: "Pick a template." };
  const kind = SITE_KINDS.find((k) => k.id === c.kind)?.id;
  if (!kind) return { message: "Pick what the website is for." };
  const d = (c.design ?? {}) as Record<string, unknown>;
  const accent = /^#[0-9a-fA-F]{6}$/.test(String(d.accent)) ? String(d.accent) : null;
  const background = SITE_BACKGROUNDS.find((x) => x.id === d.background)?.id;
  const fonts = SITE_FONT_PAIRS.find((x) => x.id === d.fonts)?.id;
  const corners = SITE_CORNERS.find((x) => x.id === d.corners)?.id;
  if (!accent || !background || !fonts || !corners) return { message: "Check the design: pick a colour, background, fonts and corners." };
  const textColour = /^#[0-9a-fA-F]{6}$/.test(String(d.text)) ? String(d.text).toUpperCase() : undefined;
  const buttons = (["square", "rounded", "pill"] as const).find((b) => b === d.buttons);
  const parts = SITE_PARTS.map((p) => p.id).filter((p) => Array.isArray(c.parts) && c.parts.includes(p));
  const hidden = SITE_PARTS.map((p) => p.id).filter((p) => Array.isArray(c.hidden) && c.hidden.includes(p) && !parts.includes(p));
  const w = (c.words ?? {}) as Record<string, unknown>;
  const words = { headline: str(w.headline, 120), line: str(w.line, 300), about: str(w.about, 3000) };
  // Photos: only files uploaded to this business's website folder.
  const photo = (v: unknown) => {
    const p = v as { path?: unknown; name?: unknown } | null;
    const path = typeof p?.path === "string" ? p.path : "";
    return path && isBusinessFilePath(businessId, path) && path.split("/")[1] === "site" ? { path, name: str(p?.name, 255) || "photo" } : null;
  };
  const cover = photo(c.cover) ?? undefined;
  const logo = photo(c.logo);
  const logoShape = (["square", "round", "wide"] as const).find((x) => x === c.logoShape);
  const gallery = (Array.isArray(c.gallery) ? c.gallery : []).slice(0, 24).map(photo).filter((x): x is { path: string; name: string } => !!x);
  // Questions, service cards and recent work as the owner edited them.
  // A work photo may also be one the owner sent the assistant in the chat.
  const workPhoto = (v: unknown) => {
    const p = v as { path?: unknown; name?: unknown } | null;
    const path = typeof p?.path === "string" ? p.path : "";
    return path && isBusinessFilePath(businessId, path) && ["site", "chat"].includes(path.split("/")[1]) ? { path, name: str(p?.name, 255) || "photo" } : null;
  };
  const lists = readLists(c.lists, workPhoto);
  // Words, titles and pictures the AI took from the business's records (Fill from my records).
  const { readFilled } = await import("@/engine/siteFill");
  const filled = readFilled(c.filled, photo);
  const address = str(c.address, 300).trim();
  const phone = str(c.phone, 40).trim();
  // Booking on another site (Jane App…): the Book buttons open it. An empty box keeps what's saved.
  const { cleanBookingUrl } = await import("@/engine/bookingLinks");
  const booking = cleanBookingUrl(str(c.bookingUrl, 600));
  if ("error" in booking) return { message: booking.error };
  const { commitChangeSet, getCurrentBlueprint } = await import("@/server/blueprints");
  const bp = await getCurrentBlueprint(db, businessId);
  // What the owner kept from their current website (checked again here): its services, people,
  // questions and opening hours fill the page, its contact details and social pages the shop.
  const { cleanImport, importDetails, importSections } = await import("@/engine/siteImport");
  const imported = c.imported ? cleanImport(c.imported) : null;
  // Copies of their site's pictures (services', people's and pages' own), only files in the website folder.
  const { cleanImages } = await import("@/server/websiteImport");
  const images = cleanImages(c.images, photo);
  const file = (u: string | undefined) => (u ? images[u] : undefined);
  // With booking, the opening hours are the app's own (what the owner confirmed), so the site and booking agree.
  const extra = imported ? { ...importSections(imported, file), ...(imported.hours && !bp.scheduling ? { hours: imported.hours } : {}) } : undefined;
  // Pages of their current site to make again (only ones that site has): all of them unless the owner chose.
  const wanted = Array.isArray(c.pages) ? new Set(c.pages.filter((x): x is string => typeof x === "string")) : null;
  // One page, or a full website: the old site's pages (as ticked), else a page for each main part.
  const { plannedPages } = await import("@/engine/siteOldPages");
  const kept = (imported?.pages ?? []).filter((p) => !wanted || wanted.has(p.kind)).map((p) => ({ ...p, ...(file(p.image) ? { photo: file(p.image) } : {}) }));
  const oldPages = c.layout === "one" ? [] : c.layout === "pages" && !imported?.pages?.length ? plannedPages("pages", []) : kept;
  if (imported && !c.words) {
    const { startWords } = await import("@/engine/siteTemplates");
    const fresh = startWords(bp, kind);
    words.headline = imported.name || fresh.headline;
    words.line = imported.tagline || fresh.line;
    words.about = imported.about || fresh.about;
  }
  const found = imported ? importDetails(imported) : null;
  const typedAddress = address || found?.address || "";
  const typedPhone = phone || found?.phone || "";
  // Only what was typed (or kept) and differs; an empty box never clears what's already saved.
  const details = {
    ...(typedAddress && typedAddress !== bp.business.address ? { address: typedAddress } : {}),
    ...(typedPhone && typedPhone !== bp.business.phone ? { phone: typedPhone } : {}),
    ...(logo && logo.path !== bp.business.logo?.path ? { logo } : {}),
    ...(logoShape && logoShape !== bp.business.logoShape ? { logoShape } : {}),
    ...(booking.url && booking.url !== bp.business.bookingUrl ? { bookingUrl: booking.url } : {}),
    ...(found?.email && !bp.business.email ? { email: found.email } : {}),
    ...(found?.website && !bp.business.website ? { website: found.website } : {}),
    ...(found?.socials?.length && !bp.business.socials?.length ? { socials: found.socials } : {}),
  };
  // Their old site's pages about each person and treatment (a full website only), booking with each.
  const { detailPlan } = await import("@/server/websiteImport");
  const people = imported && c.layout !== "one" ? await detailPlan(db, businessId, bp, imported, file) : null;
  if (people && Object.keys(people.bookingUrls).length) Object.assign(details, { bookingUrls: { ...(bp.business.bookingUrls ?? {}), ...people.bookingUrls } });
  const business = { ...bp.business, ...details };
  const choice = { template, kind, parts, ...(hidden.length ? { hidden } : {}), words, design: { accent, background, fonts, corners, ...(textColour ? { text: textColour } : {}), ...(buttons ? { buttons } : {}) }, ...(cover ? { cover } : {}), ...(gallery.length ? { gallery } : {}), ...(extra && Object.keys(extra).length ? { extra } : {}), ...(lists ? { lists } : {}), ...(oldPages.length ? { pages: oldPages } : {}), ...(people?.details.length ? { details: people.details, refs: people.refs } : {}), ...(filled ? { filled } : {}) };
  const built = buildSite({ ...bp, business }, choice);
  const theme = designTheme(choice.design, bp.theme);
  // A published website keeps going while the new one waits in a draft; one nobody sees yet (made at
  // sign-up, not published) is simply made again, the owner's own extra pages kept.
  const live = !!bp.site?.enabled;
  const again = bp.site && !live ? { ...setupDraft({ ...bp, business }, built, theme).site, enabled: false, ...(bp.site.tracking ? { tracking: bp.site.tracking } : {}), ...(bp.site.favicon ? { favicon: bp.site.favicon } : {}) } : null;
  const ops = [
    ...(Object.keys(details).length ? [{ op: "updateBusiness" as const, business: details }] : []),
    ...(live ? [{ op: "setSiteDraft" as const, draft: setupDraft({ ...bp, business }, built, theme) }] : [{ op: "setTheme" as const, theme }, { op: "setSite" as const, site: again ?? built }]),
  ];
  try {
    await commitChangeSet(db, businessId, { baseVersion: bp.version, source: "ui", summary: live ? "Website setup: a new design in a draft" : bp.site ? "Website setup: make the website again" : "Website setup: make the website", ops });
  } catch (e) {
    return { message: e instanceof Error ? e.message : "Couldn’t make the website." };
  }
  const { revalidatePath } = await import("next/cache");
  revalidatePath(`/b/${businessId}`, "layout");
  return { ok: true, draft: live };
}

/** One page's title and description for search engines and link previews (the home page: pageId ""). */
export async function savePageSearch(businessId: string, pageId: string, form: FormData): Promise<void> {
  const db = await ownerDb(businessId);
  if (!db) return;
  const title = String(form.get("title") ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const description = String(form.get("description") ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  const { commitChangeSet, getCurrentBlueprint } = await import("@/server/blueprints");
  const live = await getCurrentBlueprint(db, businessId);
  // While drafting, the title goes in the draft like every other change.
  const { draftBlueprint } = await import("@/engine/siteDraft");
  const bp = draftBlueprint(live);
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
  const summary = `Search title for ${page ? page.title : "the home page"}`;
  if (live.site?.draft) {
    await saveSiteDraft(businessId, ops, summary, live.site.draft.rev);
    return;
  }
  await commitChangeSet(db, businessId, { baseVersion: bp.version, source: "ui", summary, ops });
  const { revalidatePath } = await import("next/cache");
  revalidatePath(`/b/${businessId}`, "layout");
}

type Draftable = import("@/schema/changeSet").Operation;
type ActionResult = { ok?: boolean; message?: string };

/** Commits a change to the website draft (or starts one); revalidates the website screens. */
async function commitDraft(businessId: string, change: (bp: import("@/schema/blueprint").Blueprint) => { draft: import("@/schema/blueprint").SiteDraft | null; summary: string } | string | null): Promise<ActionResult> {
  const db = await ownerDb(businessId);
  if (!db) return { message: "Only owners and admins can change the website." };
  const { commitChangeSet, getCurrentBlueprint } = await import("@/server/blueprints");
  const bp = await getCurrentBlueprint(db, businessId);
  if (!bp.site) return { message: "Make the website first." };
  let next;
  try {
    next = change(bp);
  } catch (e) {
    return { message: e instanceof Error ? e.message : "Couldn’t change the draft." };
  }
  if (typeof next === "string") return { message: next };
  if (!next) return { ok: true };
  try {
    await commitChangeSet(db, businessId, { baseVersion: bp.version, source: "ui", summary: next.summary, ops: [{ op: "setSiteDraft", draft: next.draft }] });
  } catch (e) {
    return { message: e instanceof Error ? e.message : "Couldn’t save the draft." };
  }
  const { revalidatePath } = await import("next/cache");
  revalidatePath(`/b/${businessId}`, "layout");
  return { ok: true };
}

/** Website › Start a draft: a copy of the live site to change without visitors seeing it. */
export async function startSiteDraft(businessId: string): Promise<ActionResult> {
  const { startDraft } = await import("@/engine/siteDraft");
  return commitDraft(businessId, (bp) => (bp.site?.draft ? null : { draft: startDraft(bp), summary: "Start a website draft" }));
}

/**
 * Saves changes made in the draft. The editors send the same ops they'd send for the live site;
 * they're applied to the draft (checked like any change) and only the draft is saved. `rev` is the
 * draft the editor started from: if it changed since (another tab), nothing is saved.
 */
export async function saveSiteDraft(businessId: string, ops: Draftable[], summary: string, rev: number): Promise<string | null> {
  const { applyChangeSet } = await import("@/engine/changeSet");
  const { DRAFT_OPS, draftBlueprint, draftFromVirtual } = await import("@/engine/siteDraft");
  const r = await commitDraft(businessId, (bp) => {
    const d = bp.site?.draft;
    if (!d) return "The draft was published or dropped. Reload to see the website as it is.";
    if (d.rev !== rev) return "The draft changed in another window. Reload to see the newest draft.";
    if (!Array.isArray(ops) || !ops.length) return null;
    if (ops.some((o) => !DRAFT_OPS.has(o?.op))) return "That change can't go in the website draft.";
    // Applied like a live change, so the draft is always a site that could go live.
    const virtual = applyChangeSet(draftBlueprint(bp), { baseVersion: bp.version, source: "ui", ops }).blueprint;
    return { draft: draftFromVirtual(bp, virtual, d), summary: `Draft: ${String(summary ?? "website change").slice(0, 120)}` };
  });
  return r.ok ? null : (r.message ?? "Couldn’t save the draft.");
}

/** Website › Design while drafting: the site's style goes in the draft. */
export async function saveDraftStyle(businessId: string, style: unknown): Promise<ActionResult> {
  const { SiteStyle } = await import("@/schema/blueprint");
  const parsed = style === null ? null : SiteStyle.safeParse(style);
  if (parsed && !parsed.success) return { message: "Check the colours: each is a colour like #2F6FD6." };
  const { draftFromVirtual, draftBlueprint } = await import("@/engine/siteDraft");
  const r = await commitDraft(businessId, (bp) => {
    const d = bp.site?.draft;
    if (!d) return "Start a draft first.";
    const virtual = draftBlueprint(bp);
    const { style: _old, ...rest } = virtual.site!;
    void _old;
    const clean = parsed?.data && Object.keys(parsed.data).length ? parsed.data : undefined;
    const site = clean ? { ...rest, style: clean } : rest;
    if (JSON.stringify(site) === JSON.stringify(virtual.site)) return null;
    return { draft: draftFromVirtual(bp, { ...virtual, site }, d), summary: "Draft: website style" };
  });
  return r.ok ? { ok: true, message: "Saved in the preview. Visitors see it once you publish." } : r;
}

/** Website › Check: marks one page as looked over, as the draft shows it now. */
export async function checkDraftPage(businessId: string, key: string): Promise<ActionResult> {
  const { checkPage } = await import("@/engine/siteDraft");
  return commitDraft(businessId, (bp) => (bp.site?.draft ? { draft: checkPage(bp, key), summary: "Draft: page looked over" } : "There's no draft."));
}

/** Website › Drop the draft: visitors keep the live site; the draft's changes are gone (undo brings them back). */
export async function discardSiteDraft(businessId: string): Promise<ActionResult> {
  return commitDraft(businessId, (bp) => (bp.site?.draft ? { draft: null, summary: "Drop the website draft" } : null));
}

/** Website › Publish: the draft goes live in one change (one undo puts the old site back). Only once every changed page was looked over. */
export async function publishSiteDraft(businessId: string): Promise<ActionResult> {
  const db = await ownerDb(businessId);
  if (!db) return { message: "Only owners and admins can publish the website." };
  const { commitChangeSet, getCurrentBlueprint } = await import("@/server/blueprints");
  const { publishOps, readyToPublish } = await import("@/engine/siteDraft");
  const bp = await getCurrentBlueprint(db, businessId);
  if (!bp.site?.draft) return { message: "There's no draft to publish." };
  if (!readyToPublish(bp)) return { message: "Look over every changed page first." };
  try {
    await commitChangeSet(db, businessId, { baseVersion: bp.version, source: "ui", summary: "Publish the website draft", ops: publishOps(bp) });
  } catch (e) {
    return { message: e instanceof Error ? e.message : "Couldn’t publish." };
  }
  const { revalidatePath } = await import("next/cache");
  revalidatePath(`/b/${businessId}`, "layout");
  return { ok: true };
}

/**
 * Website › Preview › Publish: the owner looked the website over in the preview and is happy with
 * it, so the draft goes live in one change (one undo puts the old site back), without ticking each page.
 */
export async function publishPreviewedDraft(businessId: string): Promise<ActionResult> {
  const db = await ownerDb(businessId);
  if (!db) return { message: "Only owners and admins can publish the website." };
  const { commitChangeSet, getCurrentBlueprint } = await import("@/server/blueprints");
  const { draftOtherChanges, draftPages, publishOps } = await import("@/engine/siteDraft");
  const bp = await getCurrentBlueprint(db, businessId);
  if (!bp.site?.draft) return { message: "There's no draft to publish." };
  if (!draftPages(bp).some((p) => p.status !== "same") && !draftOtherChanges(bp).length) return { message: "Your draft doesn’t change anything yet." };
  try {
    await commitChangeSet(db, businessId, { baseVersion: bp.version, source: "ui", summary: "Publish the website draft", ops: publishOps(bp) });
  } catch (e) {
    return { message: e instanceof Error ? e.message : "Couldn’t publish." };
  }
  const { revalidatePath } = await import("next/cache");
  revalidatePath(`/b/${businessId}`, "layout");
  return { ok: true };
}

/** Website › Versions: puts the website back the way it was at `version` (as a new change; undo works). */
export async function restoreSiteVersion(businessId: string, version: number): Promise<ActionResult> {
  const db = await ownerDb(businessId);
  if (!db) return { message: "Only owners and admins can change the website." };
  const { restoreSite } = await import("@/server/blueprints");
  try {
    await restoreSite(db, businessId, Number(version));
  } catch (e) {
    return { message: e instanceof Error ? e.message : "Couldn’t restore that version." };
  }
  const { revalidatePath } = await import("next/cache");
  revalidatePath(`/b/${businessId}`, "layout");
  return { ok: true };
}

/**
 * Website › Settings › Shown on the website: shows a table on the website (or stops, list null).
 * prevKey: the list being edited (null for a new one). Live site and an open draft both get it.
 */
export async function saveSiteList(businessId: string, prevKey: string | null, list: unknown): Promise<{ ok?: boolean; message?: string }> {
  const { SiteList } = await import("@/schema/blueprint");
  const parsed = list === null ? null : SiteList.safeParse(list);
  if (parsed && !parsed.success) return { message: "That list isn’t complete. Check the table and fields." };
  const key = prevKey ?? (parsed ? parsed.data.key : null);
  if (!key || !/^[a-z][a-z0-9_]{0,30}$/.test(key)) return { message: "That list isn’t complete." };
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const { data: m } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", (claims?.claims.sub as string) ?? "").maybeSingle();
  if (!m || !["owner", "admin"].includes(m.role)) return { message: "Only owners and admins can change the website." };
  const { commitChangeSet, getCurrentBlueprint } = await import("@/server/blueprints");
  const bp = await getCurrentBlueprint(supabase, businessId);
  if (!bp.site) return { message: "Make the website first." };
  if (parsed && (bp.site.lists ?? []).some((l) => l.key === parsed.data.key && l.key !== prevKey)) return { message: `Another table already uses the name ${parsed.data.key}.` };
  const table = bp.tables.find((t) => t.id === (parsed ? parsed.data.table : bp.site!.lists?.find((l) => l.key === key)?.table));
  try {
    await commitChangeSet(supabase, businessId, {
      baseVersion: bp.version,
      source: "ui",
      summary: parsed ? `Show ${table?.label ?? "a table"} on the website` : `Stop showing ${table?.label ?? "a table"} on the website`,
      ops: [{ op: "setSiteList", key, list: parsed ? parsed.data : null }],
    });
  } catch (e) {
    return { message: e instanceof Error ? e.message : "Couldn’t save." };
  }
  const { revalidatePath } = await import("next/cache");
  revalidatePath(`/b/${businessId}`, "layout");
  return { ok: true };
}

/** Owners and admins of the business (the website is theirs to change), with their database client. */
async function websiteEditor(businessId: string) {
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const { data: m } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", (claims?.claims.sub as string) ?? "").maybeSingle();
  return m && ["owner", "admin"].includes(m.role) ? supabase : null;
}

/**
 * Website › Images: puts pictures the business already has (sent in the chat, uploaded by an AI app,
 * in a record) with the website's photos, as copies, so they can go on any page. The originals stay.
 */
export async function addWebsitePhotos(businessId: string, paths: string[]): Promise<{ added: number; message?: string }> {
  const supabase = await websiteEditor(businessId);
  if (!supabase) return { added: 0, message: "Only owners and admins can change the website." };
  const { isBusinessFilePath, isImageFile } = await import("@/lib/files");
  const todo = [...new Set((Array.isArray(paths) ? paths : []).filter((p): p is string => typeof p === "string"))]
    .filter((p) => isBusinessFilePath(businessId, p) && p.split("/")[1] !== "site" && isImageFile({ name: p }))
    .slice(0, 100);
  let added = 0;
  for (const from of todo) {
    const to = filePathFor(businessId, "site", from.split("/").pop() ?? "photo");
    const { error } = await supabase.storage.from(FILES_BUCKET).copy(from, to);
    if (!error) added++;
  }
  const { revalidatePath } = await import("next/cache");
  revalidatePath(`/b/${businessId}/website`);
  return added === todo.length ? { added } : { added, message: `${todo.length - added} of the photos couldn’t be added. Try again.` };
}

/** Website › Images: takes a photo out of the website's photos, when no page uses it (in the live site or the draft). */
export async function removeWebsitePhoto(businessId: string, path: string): Promise<{ ok: boolean; message?: string }> {
  const supabase = await websiteEditor(businessId);
  if (!supabase) return { ok: false, message: "Only owners and admins can change the website." };
  const { isBusinessFilePath } = await import("@/lib/files");
  if (typeof path !== "string" || !isBusinessFilePath(businessId, path) || path.split("/")[1] !== "site") return { ok: false, message: "That photo can’t be removed here." };
  const { getCurrentBlueprint } = await import("@/server/blueprints");
  const bp = await getCurrentBlueprint(supabase, businessId);
  if (JSON.stringify(bp.site ?? {}).includes(path)) return { ok: false, message: "A page of your website uses this photo. Change it there first." };
  const { error } = await supabase.storage.from(FILES_BUCKET).remove([path]);
  if (error) return { ok: false, message: "Couldn’t remove the photo. Try again." };
  const { revalidatePath } = await import("next/cache");
  revalidatePath(`/b/${businessId}/website`);
  return { ok: true };
}
