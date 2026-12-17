import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FILES_BUCKET, isBusinessFilePath } from "@/lib/files";
import { cleanImport, importBusinessDetails, importedServiceRows, importPictures, type SiteImport } from "@/engine/siteImport";
import type { Blueprint } from "@/schema/blueprint";
import type { CopiedPhoto } from "@/server/siteImport";

/**
 * The owner's current website as read in onboarding, kept with the business so it isn't lost
 * after the first day: website setup starts from it, and it says whether the first website could
 * be made from it (and why not). The pictures are copied into the business's own folder once.
 */

type Img = { path: string; name: string };
export interface SavedImport {
  imported: SiteImport;
  logo?: Img;
  photos: Img[];
  /** Every picture of the reading that was copied (services', people's and pages' own too), by its address on their site. */
  images?: Record<string, Img>;
  /** Whether the first website was made from it at onboarding; why not, when it wasn't. */
  website?: "made" | "failed";
  problem?: string;
  at: string;
}

const pathFor = (businessId: string) => `${businessId}/import/website/website.json`;

export async function saveImport(db: SupabaseClient, businessId: string, s: SavedImport): Promise<void> {
  // Files can be added and removed but not overwritten (storage rules), so the old one goes first.
  await db.storage.from(FILES_BUCKET).remove([pathFor(businessId)]).catch(() => undefined);
  const { error } = await db.storage.from(FILES_BUCKET).upload(pathFor(businessId), JSON.stringify(s), { contentType: "application/json" });
  if (error) throw new Error(`Couldn’t keep the website reading: ${error.message}`);
}

export { samePerson } from "@/engine/siteImport";
import { samePerson } from "@/engine/siteImport";
import type { DetailRefs, PlannedDetail } from "@/engine/siteOldPages";

/** Copies of pictures by their address on the owner's site, checked (only web addresses, only files `img` accepts). */
export function cleanImages(v: unknown, img: (x: unknown) => Img | null): Record<string, Img> {
  const out: Record<string, Img> = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const [url, file] of Object.entries(v as Record<string, unknown>).slice(0, 60)) {
    const ok = /^https?:\/\//i.test(url) && url.length <= 1000 ? img(file) : null;
    if (ok) out[url] = ok;
  }
  return out;
}

/** The kept reading, checked again (only this business's own files). Null when there's none. */
export async function loadImport(db: SupabaseClient, businessId: string): Promise<SavedImport | null> {
  const { data } = await db.storage.from(FILES_BUCKET).download(pathFor(businessId));
  if (!data) return null;
  try {
    const raw = JSON.parse(await data.text()) as Record<string, unknown>;
    const imported = cleanImport(raw.imported);
    if (!imported) return null;
    const img = (v: unknown): Img | null => {
      const p = v as { path?: unknown; name?: unknown } | null;
      return typeof p?.path === "string" && isBusinessFilePath(businessId, p.path) ? { path: p.path, name: typeof p.name === "string" ? p.name.slice(0, 255) : "photo" } : null;
    };
    const logo = img(raw.logo);
    const images = cleanImages(raw.images, img);
    return {
      imported,
      ...(logo ? { logo } : {}),
      photos: (Array.isArray(raw.photos) ? raw.photos : []).slice(0, 24).map(img).filter((x): x is Img => !!x),
      ...(Object.keys(images).length ? { images } : {}),
      ...(raw.website === "made" || raw.website === "failed" ? { website: raw.website } : {}),
      ...(typeof raw.problem === "string" ? { problem: raw.problem.slice(0, 300) } : {}),
      at: typeof raw.at === "string" ? raw.at : "",
    };
  } catch {
    return null;
  }
}

/**
 * A new business from its current website: keeps the reading, copies the logo and photos, fills in
 * the shop's details and its services list (only what's missing), then makes the first website
 * (hidden until published). Each part stands on its own, so one that fails doesn't take the rest
 * with it; what went wrong is logged and kept for website setup to show.
 */
export async function startFromWebsite(db: SupabaseClient, businessId: string, read: SiteImport, makeWebsite: (input: Record<string, unknown>) => Promise<{ ok?: boolean; message?: string }>): Promise<void> {
  const { copySitePhotos, readSiteMenu } = await import("@/server/siteImport");
  const { commitChangeSet, getCurrentBlueprint } = await import("@/server/blueprints");
  const fail = (what: string, e: unknown) => console.error(`start from website (${businessId}): ${what}:`, e instanceof Error ? e.message : e);

  // 1. The pictures (the logo, photos, and each service's, person's and page's own), into the business's
  // own folder; and the site's menu, when the reading has none (one kept from before pages were read).
  const urls = importPictures(read);
  const [copied, menu] = await Promise.all([
    urls.length ? copySitePhotos(db, businessId, urls).catch((e) => (fail("copying photos", e), [] as (CopiedPhoto | null)[])) : [],
    read.pages?.length ? [] : readSiteMenu(read.url).catch((e) => (fail("reading the menu", e), [])),
  ]);
  const imported: SiteImport = menu.length ? { ...read, pages: menu } : read;
  const images: Record<string, Img> = {};
  urls.forEach((u, i) => {
    const c = copied[i];
    if (c) images[u] = { path: c.path, name: c.name };
  });
  const logoCopy = imported.logo ? (copied[urls.indexOf(imported.logo)] ?? null) : null;
  const logo = logoCopy ? { path: logoCopy.path, name: logoCopy.name } : null;
  // Photos for the website's backgrounds and gallery: not portraits (a face blown up behind a
  // heading) and not thumbnails. The cover goes first: the widest landscape photo, if it's big enough.
  const sized = (u: string) => copied[urls.indexOf(u)] ?? null;
  const fits = (u: string) => {
    const c = sized(u);
    return !c?.width || !c.height || (c.width >= 600 && c.height <= c.width * 1.1);
  };
  const usable = (imported.photos ?? []).filter((u) => images[u] && fits(u));
  const big = usable.filter((u) => (sized(u)?.width ?? 0) >= 1000 && (sized(u)?.width ?? 0) >= (sized(u)?.height ?? 0) * 1.2);
  const photos = [...big.slice(0, 1), ...usable.filter((u) => u !== big[0])].map((u) => images[u]);
  const saved: SavedImport = { imported, ...(logo ? { logo } : {}), photos, ...(Object.keys(images).length ? { images } : {}), at: new Date().toISOString() };
  await saveImport(db, businessId, saved).catch((e) => fail("keeping the reading", e));

  // 2. The shop's details and logo (nothing already filled in is replaced).
  try {
    const bp = await getCurrentBlueprint(db, businessId);
    // A wide logo (the name written out) is shown whole, in place of the name; a mark sits in a square.
    const details = { ...importBusinessDetails(bp.business, imported), ...(logo && !bp.business.logo ? { logo, ...(logoCopy?.shape && !bp.business.logoShape ? { logoShape: logoCopy.shape } : {}) } : {}) };
    if (Object.keys(details).length) await commitChangeSet(db, businessId, { baseVersion: bp.version, source: "ui", summary: "Details from your website", ops: [{ op: "updateBusiness", business: details }] });
  } catch (e) {
    fail("details", e);
  }

  // 3. Its services, in the booking setup's services list.
  try {
    const bp: Blueprint = await getCurrentBlueprint(db, businessId);
    const s = bp.scheduling?.services;
    if (s && imported.services?.length) {
      const t = bp.tables.find((x) => x.id === s.table);
      const name = t?.primaryField ?? t?.fields.find((f) => f.type === "text")?.id;
      const { data: have } = await db.from("records").select("data").eq("business_id", businessId).eq("table_id", s.table).limit(500);
      const names = (have ?? []).map((r) => String((r.data as Record<string, unknown>)?.[name ?? ""] ?? ""));
      const { createRecord } = await import("@/server/records");
      for (const row of importedServiceRows(bp, imported, names)) await createRecord(db, businessId, s.table, row).catch((e) => fail(`service ${String(row[name ?? ""])}`, e));
    }
  } catch (e) {
    fail("services", e);
  }

  // 3b. The people, with their own portraits from the site (the team list's photo, where it has one).
  try {
    const bp: Blueprint = await getCurrentBlueprint(db, businessId);
    const p = bp.scheduling?.practitioners;
    const t = p && bp.tables.find((x) => x.id === p.table);
    const nameField = t?.primaryField ?? t?.fields.find((f) => f.type === "text")?.id;
    const withPhoto = (imported.team ?? []).filter((m) => m.photo && images[m.photo]);
    if (p?.photo && t && nameField && withPhoto.length) {
      const { data: rows } = await db.from("records").select("id, data").eq("business_id", businessId).eq("table_id", t.id).limit(200);
      const { updateRecord } = await import("@/server/records");
      for (const m of withPhoto) {
        const row = (rows ?? []).find((r) => samePerson(String((r.data as Record<string, unknown>)?.[nameField] ?? ""), m.name));
        if (row && !(row.data as Record<string, unknown>)?.[p.photo]) await updateRecord(db, businessId, t.id, row.id, { [p.photo]: images[m.photo!] }).catch((e) => fail(`photo of ${m.name}`, e));
      }
    }
  } catch (e) {
    fail("team photos", e);
  }

  // 4. The first website, from all of it.
  let r: { ok?: boolean; message?: string };
  try {
    // A full website, with a page for each part, as their current one has (they can change it to one page).
    r = await makeWebsite({ imported, images, layout: "pages", ...(logo ? { logo, ...(logoCopy?.shape ? { logoShape: logoCopy.shape } : {}) } : {}), ...(photos[0] ? { cover: photos[0] } : {}), ...(photos.length > 1 ? { gallery: photos.slice(1, 25) } : {}) });
  } catch (e) {
    r = { message: e instanceof Error ? e.message : "Couldn’t make the website." };
  }
  if (!r.ok) fail("website", r.message);
  await saveImport(db, businessId, { ...saved, website: r.ok ? "made" : "failed", ...(r.ok ? {} : { problem: (r.message ?? "Couldn’t make the website.").slice(0, 300) }) }).catch((e) => fail("keeping the reading", e));
}

/**
 * Pages about each person and treatment of their old site, ready to make again: their pictures
 * (copies in the business's folder, by `file`), the people and services in the app to link them to,
 * and the booking links of each (a practitioner's own Jane page) by record id, for business.bookingUrls.
 */
export async function detailPlan(db: SupabaseClient, businessId: string, bp: Blueprint, imported: SiteImport, file: (url: string | undefined) => Img | undefined): Promise<{ details: PlannedDetail[]; refs: DetailRefs; bookingUrls: Record<string, string> }> {
  const list = imported.details ?? [];
  if (!list.length) return { details: [], refs: {}, bookingUrls: {} };
  const rowsOf = async (table: string | undefined) => {
    const t = table ? bp.tables.find((x) => x.id === table) : undefined;
    const nameField = t?.primaryField ?? t?.fields.find((f) => f.type === "text")?.id;
    if (!t || !nameField) return [];
    const { data } = await db.from("records").select("id, data").eq("business_id", businessId).eq("table_id", t.id).limit(300);
    return (data ?? []).map((r) => ({ id: String(r.id), name: String((r.data as Record<string, unknown>)?.[nameField] ?? "") })).filter((r) => r.name);
  };
  const [members, services] = await Promise.all([rowsOf(bp.scheduling?.practitioners.table), rowsOf(bp.scheduling?.services.table)]);
  const same = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === b.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const bookingUrls: Record<string, string> = {};
  const details = list.map((d): PlannedDetail => {
    const { photo, booking, ...rest } = d;
    const id = d.kind === "person" ? members.find((m) => samePerson(m.name, d.name))?.id : services.find((x) => same(x.name, d.name))?.id;
    if (id && booking && !bp.business.bookingUrls?.[id]) bookingUrls[id] = booking;
    const pic = file(photo);
    return { ...rest, ...(pic ? { photo: pic } : {}) };
  });
  return { details, refs: { members, services }, bookingUrls };
}
