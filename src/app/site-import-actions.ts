"use server";

import type { SiteImport } from "@/engine/siteImport";
import { getClaims } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { publicAiLeft, recordPublicAi, visitorKey } from "@/server/publicAi";
import { readWebsite } from "@/server/siteImport";

/** At most this much (USD) on one reading, whoever pays for it. */
const MAX_READ_USD = 0.1;

/**
 * Onboarding and website setup: reads the owner's current website and returns what it found, for
 * the owner to keep or drop. Nothing is saved here. In website setup (`businessId`, an owner or
 * admin) the small model call comes out of the business's AI allowance; in onboarding, open to
 * signed-out visitors, it's on the public daily budget. Without budget, only what the site itself
 * marks up (its business details and links) is read.
 */
export async function readCurrentWebsite(url: string, businessId?: string): Promise<{ import: SiteImport; full: boolean; why?: string } | { error: string }> {
  const input = String(url ?? "").trim().slice(0, 500);
  if (!input) return { error: "Type your website’s address." };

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
      const visitor = await visitorKey();
      left = await publicAiLeft("pick", visitor);
      charge = async (r) => {
        if (r.ok && r.cost > 0) await recordPublicAi("pick", visitor, r.cost).catch((e) => void console.error("public ai usage", e));
      };
    } catch {
      left = 0;
    }
  }

  const read = await readWebsite(input, Math.min(left, MAX_READ_USD));
  await charge?.(read);
  if (!read.ok) return { error: read.message };
  // `full`: the words were read too (services, team, questions); else only what the site marks up.
  return { import: read.import, full: read.full, ...(read.why ? { why: read.why } : {}) };
}
