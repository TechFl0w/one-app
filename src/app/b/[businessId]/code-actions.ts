"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { tenantDb } from "@/lib/supabase/tenant";
import { getClaims } from "@/lib/auth";
import { cleanHost, keySettings } from "@/integrations/keyPresets";
import { markResolved } from "@/agent/chatFlow";
import { loadConversation, saveConversation } from "@/server/ownerChat";
import type { ChatItem } from "@/agent/transcript";

async function requireManager(businessId: string) {
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const uid = (claims?.claims.sub as string | undefined) ?? "";
  const { data } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", uid).maybeSingle();
  if (!data || !["owner", "admin"].includes(data.role)) throw new Error("Only owners and admins can manage API keys");
  return { supabase, uid };
}

export type KeyState = { ok?: boolean; message?: string };

/** Checks and stores a key in Supabase Vault (encrypted); only the server can read it back. */
async function storeApiKey(businessId: string, k: { name: string; host: string; header: string; prefix: string; value: string }): Promise<KeyState> {
  const name = k.name.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "_");
  const host = cleanHost(k.host);
  const header = k.header.trim() || "Authorization";
  // People paste "Bearer abc…" or a key with a stray line break: keep only the key itself.
  const value = k.value.trim().replace(/^bearer\s+/i, "").replace(/\s+/g, "");
  if (!/^[A-Z][A-Z0-9_]{0,39}$/.test(name)) return { ok: false, message: "Name it in capitals, e.g. SHIPPO." };
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return { ok: false, message: "Enter the API’s host, e.g. api.goshippo.com." };
  if (!/^[A-Za-z0-9-]{1,40}$/.test(header)) return { ok: false, message: "That header name doesn’t look right." };
  if (k.prefix.length > 30 || /[\r\n]/.test(k.prefix)) return { ok: false, message: "That doesn’t look like a key prefix." };
  if (!value) return { ok: false, message: "Paste the key." };
  const { error } = await tenantDb(businessId).rpc("set_business_secret", { bid: businessId, p_name: name, p_host: host, p_header: header, p_prefix: k.prefix, p_value: value });
  if (error) return { ok: false, message: error.message };
  revalidatePath(`/b/${businessId}/settings/code`);
  return { ok: true, message: `Saved ${name}.` };
}

/**
 * Saves an API key from Settings. Only host and key are needed: a known API's header and prefix
 * are filled in from its preset, others default to Authorization: Bearer (changeable under
 * "Advanced"). The value is write-only: nobody (and no code) can read it back through the app.
 */
export async function saveApiKey(businessId: string, _prev: KeyState, form: FormData): Promise<KeyState> {
  try {
    await requireManager(businessId);
    const advanced = form.get("advanced") === "1";
    const prefixRaw = String(form.get("prefix") ?? "");
    const s = keySettings({
      host: String(form.get("host") ?? ""),
      name: String(form.get("name") ?? "").trim() || undefined,
      ...(advanced ? { header: String(form.get("header") ?? "").trim() || undefined, prefix: prefixRaw === "none" ? "" : prefixRaw } : {}),
    });
    return await storeApiKey(businessId, { ...s, value: String(form.get("value") ?? "") });
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn’t save." };
  }
}

/**
 * Saves the key the assistant asked for in the chat. Its settings come from the stored chat (what
 * the owner was shown), not from the browser; the key goes straight to the Vault, never to the model.
 */
export async function saveChatApiKey(businessId: string, chatId: string, itemId: string, value: string): Promise<KeyState & { transcript?: ChatItem[] }> {
  try {
    const { supabase, uid } = await requireManager(businessId);
    const convo = await loadConversation(supabase, businessId, uid, chatId);
    const item = convo.transcript.find((i) => i.id === itemId);
    const req = item?.response?.keyRequest;
    if (!item || !req) return { ok: false, message: "This request is gone — ask the assistant again." };
    if (item.resolved) return { ok: false, message: "This key was already saved." };
    const r = await storeApiKey(businessId, { name: req.name, host: req.host, header: req.header, prefix: req.prefix, value });
    if (!r.ok) return r;
    const transcript = markResolved(convo.transcript, itemId, "saved");
    await saveConversation(supabase, businessId, uid, chatId, convo.history, transcript);
    return { ok: true, message: `Saved ${req.name}.`, transcript };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn’t save." };
  }
}

export async function removeApiKey(businessId: string, name: string) {
  await requireManager(businessId);
  await tenantDb(businessId).from("business_secrets").delete().eq("business_id", businessId).eq("name", name);
  revalidatePath(`/b/${businessId}/settings/code`);
}
