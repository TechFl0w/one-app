"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getClaims } from "@/lib/auth";
import { getCurrentBlueprint } from "@/server/blueprints";

async function requireManager(businessId: string) {
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const uid = (claims?.claims.sub as string | undefined) ?? "";
  const { data } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", uid).maybeSingle();
  if (!data || !["owner", "admin"].includes(data.role)) throw new Error("Only owners and admins can manage API keys");
}

export type KeyState = { ok?: boolean; message?: string };

/** Saves an API key. The value is write-only: nobody (and no code) can read it back through the app. */
export async function saveApiKey(businessId: string, _prev: KeyState, form: FormData): Promise<KeyState> {
  try {
    await requireManager(businessId);
    const name = String(form.get("name") ?? "").trim().toUpperCase().replace(/[^A-Z0-9_]/g, "_");
    const host = String(form.get("host") ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    const header = String(form.get("header") ?? "Authorization").trim() || "Authorization";
    const prefixRaw = String(form.get("prefix") ?? "");
    const value = String(form.get("value") ?? "").trim();
    if (!/^[A-Z][A-Z0-9_]{0,39}$/.test(name)) return { ok: false, message: "Name it in capitals, e.g. SHIPPO." };
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return { ok: false, message: "Enter the API’s host, e.g. api.goshippo.com." };
    if (!/^[A-Za-z0-9-]{1,40}$/.test(header)) return { ok: false, message: "That header name doesn’t look right." };
    if (!value) return { ok: false, message: "Paste the key." };
    const prefix = prefixRaw === "none" ? "" : prefixRaw || "Bearer ";
    // The value goes straight into Supabase Vault (encrypted); only the server can read it back.
    const { error } = await createAdminClient().rpc("set_business_secret", { bid: businessId, p_name: name, p_host: host, p_header: header, p_prefix: prefix, p_value: value });
    if (error) return { ok: false, message: error.message };
    revalidatePath(`/b/${businessId}/settings/code`);
    return { ok: true, message: `Saved ${name}.` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn’t save." };
  }
}

export async function removeApiKey(businessId: string, name: string) {
  await requireManager(businessId);
  await createAdminClient().from("business_secrets").delete().eq("business_id", businessId).eq("name", name);
  revalidatePath(`/b/${businessId}/settings/code`);
}

/**
 * Saves the key a connected app asked for in the chat. Name, host and header come from the app's
 * entry in the setup, not from the browser, so the key only ever goes where the connection says.
 */
export async function saveConnectorKey(businessId: string, connectorId: string, value: string): Promise<KeyState> {
  try {
    await requireManager(businessId);
    const key = value.trim();
    if (!key) return { ok: false, message: "Paste the key." };
    if (key.length > 4000) return { ok: false, message: "That’s too long for a key." };
    const bp = await getCurrentBlueprint(createAdminClient(), businessId);
    const app = bp.connectors?.find((c) => c.id === connectorId);
    if (!app || app.auth.kind !== "api_key") return { ok: false, message: "This connection doesn’t need a key any more." };
    const { secret, host, header, prefix } = app.auth;
    const { error } = await createAdminClient().rpc("set_business_secret", { bid: businessId, p_name: secret, p_host: host, p_header: header, p_prefix: prefix, p_value: key });
    if (error) return { ok: false, message: error.message };
    revalidatePath(`/b/${businessId}/settings/integrations`);
    return { ok: true, message: `Saved. It’s only sent to ${host}.` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn’t save." };
  }
}
