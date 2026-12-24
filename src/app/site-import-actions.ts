"use server";

import type { SiteImport } from "@/engine/siteImport";
import { getClaims } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { accountKey, publicAiLeft, recordPublicAi, signedInReadLimit, visitorKey } from "@/server/publicAi";
import { readPastedText, readWebsite } from "@/server/siteImport";

/** At most this much (USD) on one reading, whoever pays for it. */
const MAX_READ_USD = 0.1;

/**
 * Onboarding and website setup: reads the owner's current website and returns what it found, for
 * the owner to keep or drop. Nothing is saved here. In website setup (`businessId`, an owner or
 * admin) the small model call comes out of the business's AI allowance; in onboarding, open to
 * signed-out visitors, it's on the public daily budget. Without budget, only what the site itself
 * marks up (its business details and links) is read.
 */
type Read = (budget: number) => ReturnType<typeof readWebsite>;

/** Runs a reading on the right budget: the business's AI allowance, or the person's own (signed in), or the public one. */
async function onBudget(businessId: string | undefined, read: Read): Promise<{ import: SiteImport; full: boolean; why?: string } | { error: string }> {
  let charge: ((r: Awaited<ReturnType<typeof readWebsite>>) => Promise<void>) | null = null;
  let left = 0;
  if (businessId) {
    const supabase = await createClient();
    const { data: claims } = await getClaims();
    const { data: m } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", (claims?.claims.sub as string) ?? "").maybeSingle();
    if (!m || !["owner", "admin"].includes(m.role)) return { error: "Only owners and admins can change the website." };
    const { aiAllowanceLeft, logUsage } = await import("@/server/ownerChat");
    left = await aiAllowanceLeft(supabase, businessId).then((a) => a.left).catch(() => 0);
    charge = async (r) => {
      if (r.ok && r.usage) await logUsage(supabase, businessId, r.usage);
    };
  } else {
    try {
      // Signed in (setting up a new business): their own daily allowance, so trying a few sites
      // doesn't use up the small amount a passer-by gets. Signed out: the public one.
      const { data: claims } = await getClaims().catch(() => ({ data: null }));
      const sub = claims?.claims.sub;
      const visitor = sub ? accountKey(sub) : await visitorKey();
      left = sub ? await publicAiLeft("pick", visitor, undefined, undefined, signedInReadLimit()) : await publicAiLeft("pick", visitor);
      charge = async (r) => {
        if (r.ok && r.cost > 0) await recordPublicAi("pick", visitor, r.cost).catch((e) => void console.error("public ai usage", e));
      };
    } catch {
      left = 0;
    }
  }

  const result = await read(Math.min(left, MAX_READ_USD));
  await charge?.(result);
  if (!result.ok) return { error: result.message };
  if (!result.full) console.error("website import: basics only:", result.why ?? "no reading");
  // `full`: the words were read too (services, team, questions); else only what the site marks up.
  return { import: result.import, full: result.full, ...(result.why ? { why: result.why } : {}) };
}

export async function readCurrentWebsite(url: string, businessId?: string): Promise<{ import: SiteImport; full: boolean; why?: string } | { error: string }> {
  const input = String(url ?? "").trim().slice(0, 500);
  if (!input) return { error: "Type your website’s address." };
  return onBudget(businessId, (budget) => readWebsite(input, budget));
}

/** When the site can't be read: the owner pastes their services, team, hours and words instead. */
export async function readPastedDetails(url: string, text: string, businessId?: string): Promise<{ import: SiteImport; full: boolean; why?: string } | { error: string }> {
  const input = String(url ?? "").trim().slice(0, 500);
  if (!input) return { error: "Type your website’s address first." };
  return onBudget(businessId, (budget) => readPastedText(input, String(text ?? ""), budget));
}
