"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getClaims } from "@/lib/auth";
import { commitChangeSet, getCurrentBlueprint } from "@/server/blueprints";

async function ownerDb(businessId: string) {
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const { data: m } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", (claims?.claims.sub as string) ?? "").maybeSingle();
  return m && ["owner", "admin"].includes(m.role) ? supabase : null;
}

/**
 * Setup's website step: publish the website the owner just looked over, then on to getting paid
 * (Stripe checks the address, so the site has to be live first). A draft of it goes live with it.
 * Owners and admins only.
 */
export async function publishFromSetup(businessId: string) {
  const supabase = await ownerDb(businessId);
  if (!supabase) redirect(`/b/${businessId}/welcome?step=website`);
  const bp = await getCurrentBlueprint(supabase, businessId);
  if (bp.site && !bp.site.enabled) {
    const { publishOps } = await import("@/engine/siteDraft");
    const ops = bp.site.draft
      ? publishOps(bp).map((op) => (op.op === "setSite" ? { ...op, site: { ...op.site, enabled: true } } : op))
      : [{ op: "setSite" as const, site: { ...bp.site, enabled: true } }];
    await commitChangeSet(supabase, businessId, { baseVersion: bp.version, source: "ui", summary: "Publish the website", ops });
  }
  revalidatePath(`/b/${businessId}`, "layout");
  redirect(`/b/${businessId}/welcome?step=payments&published=1`);
}

/**
 * Setup's website step: the website as one page, or as a full website with a page for each part
 * (the pages of the owner's current website when it was read at sign-up, else the usual ones).
 * Only for a website that isn't published yet; a live one changes in Website.
 */
export async function setWebsiteLayout(businessId: string, layout: string) {
  if (layout !== "one" && layout !== "pages") return;
  const supabase = await ownerDb(businessId);
  if (!supabase) return;
  const bp = await getCurrentBlueprint(supabase, businessId);
  if (!bp.site || bp.site.enabled) return;
  const { withLayout } = await import("@/engine/siteOldPages");
  const { draftBlueprint } = await import("@/engine/siteDraft");
  let old: import("@/engine/siteOldPages").PlannedPage[] = [];
  let services: import("@/engine/siteOldPages").ServiceRow[] = [];
  let people: Awaited<ReturnType<typeof import("@/server/websiteImport").detailPlan>> | null = null;
  if (layout === "pages") {
    const { loadImport, saveImport } = await import("@/server/websiteImport");
    const saved = await loadImport(supabase, businessId).catch(() => null);
    const images = saved?.images ?? {};
    const file = (u: string | undefined) => (u ? images[u] : undefined);
    old = (saved?.imported.pages ?? []).map((p) => (file(p.image) ? { ...p, photo: file(p.image) } : p));
    if (saved) services = (await import("@/engine/siteImport")).importSections(saved.imported, file).services ?? [];
    if (saved) people = await (await import("@/server/websiteImport")).detailPlan(supabase, businessId, bp, saved.imported, file).catch(() => null);
    // A reading kept from before pages were read: the menu, read again once.
    if (saved && !old.length) {
      const { readSiteMenu } = await import("@/server/siteImport");
      old = await readSiteMenu(saved.imported.url).catch(() => []);
      if (old.length) await saveImport(supabase, businessId, { ...saved, imported: { ...saved.imported, pages: old } }).catch(() => undefined);
    }
  }
  // The website as it would be published (its draft, when it has one), in the other layout.
  const now = draftBlueprint(bp);
  const { draft: _d, ...plain } = now.site!;
  void _d;
  const next = withLayout(now, plain, layout, old, { services, ...(people?.details.length ? { details: people.details, refs: people.refs } : {}) });
  const ops = bp.site.draft
    ? [{ op: "setSiteDraft" as const, draft: { ...bp.site.draft, site: next, rev: bp.site.draft.rev + 1 } }]
    : [{ op: "setSite" as const, site: { ...next, enabled: false } }];
  await commitChangeSet(supabase, businessId, { baseVersion: bp.version, source: "ui", summary: layout === "one" ? "Website: one page" : "Website: a page for each part", ops });
  revalidatePath(`/b/${businessId}`, "layout");
}
