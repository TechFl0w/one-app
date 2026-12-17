"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createBusiness } from "@/server/blueprints";
import { createRecord } from "@/server/records";
import { templateById, withHiddenPages, type Answers } from "@/templates";
import { resolveSeed } from "@/templates/types";
import { applyTailoring, cleanTailoring } from "@/templates/tailor";
import { withLearnings } from "@/server/control";
import { cleanImport } from "@/engine/siteImport";

/**
 * Onboarding "Build it": builds the template on the server from the answers, then seeds it.
 * "Something else" (blank) starts empty and the assistant builds it from the owner's own words.
 */
export async function buildBusiness(input: { templateId: string; name: string; timezone: string; answers: Answers; about?: string; hidePages?: string[]; tailoring?: unknown; imported?: unknown; website?: string }): Promise<{ error?: string }> {
  const name = input.name.trim();
  if (!name || name.length > 80) return { error: "Give your business a name (up to 80 characters)." };
  const template = templateById(input.templateId);
  if (!template) return { error: "Pick what kind of business you run." };
  const about = (input.about ?? "").trim().slice(0, 600);
  if (template.id === "blank" && about.length < 15) return { error: "Tell the assistant a bit about what you need, so it can build it." };
  let timezone = "UTC";
  try {
    timezone = new Intl.DateTimeFormat("en", { timeZone: input.timezone }).resolvedOptions().timeZone;
  } catch {
    // unknown timezone: keep UTC
  }

  const supabase = await createClient();
  let id: string;
  let next: string;
  try {
    const made = template.build({ name, timezone }, input.answers ?? {});
    // Pages the owner took off the menu on the preview, and the names and fields the assistant
    // shaped for this business there (each checked again; anything that doesn't hold up is left out).
    const hidden = withHiddenPages(made.blueprint, Array.isArray(input.hidePages) ? input.hidePages.slice(0, 50) : []);
    const shaped = applyTailoring(hidden, cleanTailoring(input.tailoring, template.id), template.id);
    const fields = new Map(shaped.tables.map((t) => [t.id, new Set(t.fields.map((f) => f.id))]));
    const built = { blueprint: shaped, seed: made.seed.map((s) => ({ ...s, data: Object.fromEntries(Object.entries(s.data).filter(([k]) => fields.get(s.table)?.has(k))) })) };
    // Starts with what owners of this kind of business were found to add (control center approvals).
    const learned = await withLearnings(built.blueprint);
    // The first two days are "setting up": the owner (and their assistant) can reshape the app
    // without approving each change; deleting tables or fields still asks.
    // Their website's address, typed in onboarding, is kept even when they kept nothing from it.
    const { siteUrl } = await import("@/engine/siteImport");
    const site = siteUrl(String((input.imported as { url?: unknown } | undefined)?.url ?? input.website ?? ""));
    // "Other" on a tick-box question: what they typed is for the assistant to build (see ChatPanel's ?also=).
    const asked = otherAnswers(input.answers ?? {});
    const blueprint = { ...learned, business: { ...learned.business, ...(site ? { website: site.replace(/\/$/, "").slice(0, 200) } : {}), ...(asked ? { asked } : {}), setupUntil: new Date(Date.now() + 48 * 3_600_000).toISOString() } };
    const { seed } = built;
    id = await createBusiness(supabase, { name, blueprint });
    // Seeds may link to earlier seeds ("@ref:<name>"): a sample car belongs to a sample customer.
    const ids = new Map<string, string>();
    for (const s of seed) {
      const row = await createRecord(supabase, id, s.table, resolveSeed(s.data, ids)).catch((e) => void console.error("seed failed", s.table, e));
      if (row && s.ref) ids.set(s.ref, row.id);
    }
    // Their current website, read during onboarding: what they kept makes their new website
    // (hidden until they publish it) and fills in the shop's details. Never in the way of the app.
    const imported = input.imported ? cleanImport(input.imported) : null;
    if (imported) await websiteFromImport(supabase, id, blueprint, imported).catch((e) => void console.error("website from import failed", e));
    // Blank: open the first page with the assistant building from the owner's description.
    // Taking payments or bookings: first stop is getting paid online and sharing the booking page / website.
    // Anything else (e.g. projects): straight into the app.
    const first = blueprint.pages.find((p) => !p.hidden && !p.recordOf) ?? blueprint.pages[0];
    const takesMoney = !!blueprint.scheduling || !!blueprint.documents?.some((d) => d.kind === "invoice") || blueprint.modules.some((m) => m === "payments" || m === "orders" || m === "bookings");
    next =
      template.id === "blank" ? `/b/${id}/p/${first.id}?build=${encodeURIComponent(about)}`
      : takesMoney ? `/b/${id}/welcome`
      : asked ? `/b/${id}/p/${first.id}?also=${encodeURIComponent(asked)}`
      : `/b/${id}`;
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Something went wrong" };
  }
  redirect(next);
}

/**
 * Everything the owner kept of their current website: kept with the business, its details, logo and
 * services filled in, and the first website made from it (hidden until they publish it).
 */
async function websiteFromImport(supabase: Awaited<ReturnType<typeof createClient>>, businessId: string, bp: import("@/schema/blueprint").Blueprint, imported: import("@/engine/siteImport").SiteImport): Promise<void> {
  const { DEFAULT_PARTS, likelyKind } = await import("@/engine/siteStart");
  const { recommendedTemplate, templateFor } = await import("@/engine/siteTemplates");
  const { buildWebsite } = await import("@/app/b/[businessId]/website/actions");
  const { startFromWebsite } = await import("@/server/websiteImport");
  const kind = likelyKind(bp);
  const template = recommendedTemplate(kind);
  await startFromWebsite(supabase, businessId, imported, (input) => buildWebsite(businessId, { template, kind, design: templateFor(template).design, parts: DEFAULT_PARTS[kind], ...input }));
}

/** What the owner typed under "Other" on tick-box questions (answers "<question>:other"), joined. */
function otherAnswers(a: Answers): string | undefined {
  const said = Object.entries(a)
    .filter(([k, v]) => k.endsWith(":other") && typeof v === "string" && v.trim())
    .map(([, v]) => String(v).trim().replace(/\s+/g, " "));
  return said.length ? said.join("; ").slice(0, 300) : undefined;
}
