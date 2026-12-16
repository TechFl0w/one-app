import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FILES_BUCKET, isBusinessFilePath } from "@/lib/files";
import { cleanImport, importBusinessDetails, importedServiceRows, type SiteImport } from "@/engine/siteImport";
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
    return {
      imported,
      ...(logo ? { logo } : {}),
      photos: (Array.isArray(raw.photos) ? raw.photos : []).slice(0, 24).map(img).filter((x): x is Img => !!x),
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

  // 1. The pictures, into the business's own folder; and the site's menu, when the reading has none
  // (one kept from before pages were read, or a menu that didn't come through).
  const urls = [...(read.logo ? [read.logo] : []), ...(read.photos ?? [])];
  const [copied, menu] = await Promise.all([
    urls.length ? copySitePhotos(db, businessId, urls).catch((e) => (fail("copying photos", e), [] as (CopiedPhoto | null)[])) : [],
    read.pages?.length ? [] : readSiteMenu(read.url).catch((e) => (fail("reading the menu", e), [])),
  ]);
  const imported: SiteImport = menu.length ? { ...read, pages: menu } : read;
  const rest = [...copied];
  const logoCopy = imported.logo ? rest.shift() ?? null : null;
  const logo = logoCopy ? { path: logoCopy.path, name: logoCopy.name } : null;
  const photos = rest.filter((x): x is CopiedPhoto => !!x).map((x) => ({ path: x.path, name: x.name }));
  const saved: SavedImport = { imported, ...(logo ? { logo } : {}), photos, at: new Date().toISOString() };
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

  // 4. The first website, from all of it.
  let r: { ok?: boolean; message?: string };
  try {
    // A full website, with a page for each part, as their current one has (they can change it to one page).
    r = await makeWebsite({ imported, layout: "pages", ...(logo ? { logo, ...(logoCopy?.shape ? { logoShape: logoCopy.shape } : {}) } : {}), ...(photos[0] ? { cover: photos[0] } : {}), ...(photos.length > 1 ? { gallery: photos.slice(1, 25) } : {}) });
  } catch (e) {
    r = { message: e instanceof Error ? e.message : "Couldn’t make the website." };
  }
  if (!r.ok) fail("website", r.message);
  await saveImport(db, businessId, { ...saved, website: r.ok ? "made" : "failed", ...(r.ok ? {} : { problem: (r.message ?? "Couldn’t make the website.").slice(0, 300) }) }).catch((e) => fail("keeping the reading", e));
}
