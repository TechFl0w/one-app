"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { tenantDb } from "@/lib/supabase/tenant";
import { getClaims } from "@/lib/auth";
import { AD_TOKENS, type AdPlatform } from "@/engine/adEvents";

/**
 * Settings › Website › Ads & tracking › Server events: the owner's Meta Conversions API and TikTok
 * Events API tokens. Kept in Vault like any API key (write-only); server/adEvents.ts uses them.
 */

async function requireManager(businessId: string) {
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const uid = (claims?.claims.sub as string | undefined) ?? "";
  const { data } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", uid).maybeSingle();
  if (!data || !["owner", "admin"].includes(data.role)) throw new Error("Only owners and admins can manage ad tokens");
}

const platformOf = (p: unknown): AdPlatform => {
  if (p !== "meta" && p !== "tiktok") throw new Error("Unknown ad platform");
  return p;
};

export type TokenState = { ok?: boolean; message?: string };

/** Which server tokens are saved (never their values). */
export async function serverTokenStatus(businessId: string): Promise<Record<AdPlatform, boolean>> {
  await requireManager(businessId);
  const names = Object.values(AD_TOKENS).map((t) => t.name);
  const { data } = await tenantDb(businessId).from("business_secrets").select("name").eq("business_id", businessId).in("name", names);
  const saved = new Set(((data ?? []) as { name: string }[]).map((r) => r.name));
  return { meta: saved.has(AD_TOKENS.meta.name), tiktok: saved.has(AD_TOKENS.tiktok.name) };
}

export async function saveServerToken(businessId: string, platform: AdPlatform, _prev: TokenState, form: FormData): Promise<TokenState> {
  try {
    await requireManager(businessId);
    const t = AD_TOKENS[platformOf(platform)];
    const value = String(form.get("token") ?? "").trim();
    if (!/^\S{20,2000}$/.test(value)) return { ok: false, message: "Paste the whole access token (no spaces)." };
    const { error } = await tenantDb(businessId).rpc("set_business_secret", { bid: businessId, p_name: t.name, p_host: t.host, p_header: t.header, p_prefix: t.prefix, p_value: value });
    if (error) return { ok: false, message: error.message };
    revalidatePath(`/b/${businessId}/website`);
    return { ok: true, message: "Saved. Leads and bookings from now on are sent from the server too." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn’t save." };
  }
}

export async function removeServerToken(businessId: string, platform: AdPlatform): Promise<void> {
  await requireManager(businessId);
  const t = AD_TOKENS[platformOf(platform)];
  await tenantDb(businessId).from("business_secrets").delete().eq("business_id", businessId).eq("name", t.name);
  revalidatePath(`/b/${businessId}/website`);
}
