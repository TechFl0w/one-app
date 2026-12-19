"use server";

import { revalidatePath } from "next/cache";
import { requestOrigin } from "@/server/requestOrigin";
import { createClient } from "@/lib/supabase/server";
import { tenantDb } from "@/lib/supabase/tenant";
import { createToken, revokeToken } from "@/server/mcp";
import { createOAuthClient, removeOAuthClient } from "@/server/oauthClients";
import { cleanCallbackUrl } from "@/mcp/oauthClients";
import { loadPending, resolvePending } from "@/server/ownerChat";
import { supabaseOwnerBackend } from "@/server/ownerBackend";
import { runConfirmedAction } from "@/agent/ownerAgent";
import { getClaims } from "@/lib/auth";
import { AI_APPS_OFF, aiAppsAllowed } from "@/server/billing";
import { ZAPIER_KEY_NAME } from "@/integrations/zapier";

async function requireManager(businessId: string) {
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const uid = (claims?.claims.sub as string | undefined) ?? "";
  const { data } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", uid).maybeSingle();
  if (!data || !["owner", "admin"].includes(data.role)) throw new Error("Only owners and admins can do this");
  return { supabase, uid };
}

export async function createTokenAction(businessId: string, name: string): Promise<{ token?: string; message?: string }> {
  try {
    const { uid } = await requireManager(businessId);
    if (!(await aiAppsAllowed(businessId))) return { message: AI_APPS_OFF };
    if (!name.trim()) return { message: "Give it a name, like “Claude on my laptop”." };
    const token = await createToken(tenantDb(businessId), businessId, uid, name.trim());
    revalidatePath(`/b/${businessId}/settings/connections`);
    return { token };
  } catch (e) {
    return { message: e instanceof Error ? e.message : "Couldn’t create it." };
  }
}

/** A key for Zapier. Not an AI app, so not part of the AI apps add-on. */
export async function createZapierKeyAction(businessId: string): Promise<{ token?: string; message?: string }> {
  try {
    const { uid } = await requireManager(businessId);
    const token = await createToken(tenantDb(businessId), businessId, uid, `${ZAPIER_KEY_NAME} key`);
    revalidatePath(`/b/${businessId}/settings/integrations/zapier`);
    return { token };
  } catch (e) {
    return { message: e instanceof Error ? e.message : "Couldn’t make it." };
  }
}

export async function revokeTokenAction(businessId: string, id: string) {
  const { uid } = await requireManager(businessId);
  await revokeToken(tenantDb(businessId), businessId, uid, id);
  revalidatePath(`/b/${businessId}/settings/connections`);
  revalidatePath(`/b/${businessId}/settings/integrations/zapier`);
}

/** Sign-in details (Client ID + secret) for an AI app that won't register itself, like Muse. */
export async function createOAuthClientAction(businessId: string, label: string, callbackUrl: string): Promise<{ clientId?: string; clientSecret?: string; message?: string }> {
  try {
    await requireManager(businessId);
    if (!(await aiAppsAllowed(businessId))) return { message: AI_APPS_OFF };
    const url = cleanCallbackUrl(callbackUrl);
    if (!url) return { message: "Paste the app’s callback address — it starts with https://." };
    if (!label.trim()) return { message: "Give it a name, like “Muse”." };
    const r = await createOAuthClient(businessId, label.trim(), url);
    revalidatePath(`/b/${businessId}/settings/connections`);
    return r;
  } catch (e) {
    return { message: e instanceof Error ? e.message : "Couldn’t create them." };
  }
}

export async function removeOAuthClientAction(businessId: string, id: string) {
  await requireManager(businessId);
  await removeOAuthClient(businessId, id);
  revalidatePath(`/b/${businessId}/settings/connections`);
}

/** Approve or decline a risky action an AI app asked for. Runs as the signed-in owner. */
export async function resolveApproval(businessId: string, id: string, approve: boolean): Promise<{ ok: boolean; message?: string }> {
  const { supabase } = await requireManager(businessId);
  const [action] = await loadPending(supabase, businessId, [id]);
  if (!action) return { ok: false, message: "Already handled." };
  let report: string | undefined;
  if (!approve) {
    await resolvePending(supabase, [id], "cancelled");
  } else {
    // Links an approved action makes (a quote's customer link) use the address the owner is on.
    const r = await runConfirmedAction(supabaseOwnerBackend(supabase, businessId, { origin: await requestOrigin() }), action);
    report = r.report;
    await resolvePending(supabase, [id], r.ok ? "confirmed" : "failed");
    if (!r.ok) {
      revalidatePath(`/b/${businessId}`, "layout");
      return { ok: false, message: r.note.replace(/^\[The owner confirmed, but it failed: /, "").replace(/\]$/, "") };
    }
  }
  revalidatePath(`/b/${businessId}`, "layout");
  return { ok: true, ...(approve && report ? { message: report } : {}) };
}
