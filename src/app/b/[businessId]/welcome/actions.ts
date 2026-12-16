"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getClaims } from "@/lib/auth";
import { commitChangeSet, getCurrentBlueprint } from "@/server/blueprints";

/**
 * Setup's website step: publish the website the owner just built, then on to getting paid (Stripe
 * checks the address, so the site has to be live first). Owners and admins only.
 */
export async function publishFromSetup(businessId: string) {
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const { data: m } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", (claims?.claims.sub as string) ?? "").maybeSingle();
  if (!m || !["owner", "admin"].includes(m.role)) redirect(`/b/${businessId}/welcome?step=website`);
  const bp = await getCurrentBlueprint(supabase, businessId);
  if (bp.site && !bp.site.enabled) {
    await commitChangeSet(supabase, businessId, { baseVersion: bp.version, source: "ui", summary: "Publish the website", ops: [{ op: "setSite", site: { ...bp.site, enabled: true } }] });
  }
  revalidatePath(`/b/${businessId}`, "layout");
  redirect(`/b/${businessId}/welcome?step=payments&published=1`);
}
