"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isEmail } from "@/email/compose";
import { ensureEmailSettings, saveEmailSettings, sendEmail } from "@/server/email";
import { addDomain, checkDomain, removeDomain } from "@/server/emailDomain";
import { commitChangeSet, getCurrentBlueprint } from "@/server/blueprints";
import { FILES_BUCKET, filePathFor, isBusinessFilePath } from "@/lib/files";
import type { EmailStyle } from "@/email/html";
import type { SettingsState } from "@/components/inbox/EmailSettingsForm";

export async function markInboxRead(businessId: string, id: number) {
  const supabase = await createClient();
  await supabase.from("inbox_messages").update({ read_at: new Date().toISOString() }).eq("business_id", businessId).eq("id", id).is("read_at", null);
  revalidatePath(`/b/${businessId}`, "layout");
}

export async function saveEmailSettingsAction(businessId: string, _prev: SettingsState, form: FormData): Promise<SettingsState> {
  const fromName = String(form.get("from_name") ?? "").trim();
  const ownerEmail = String(form.get("owner_email") ?? "").trim();
  if (!fromName) return { ok: false, message: "Give the sender a name." };
  if (ownerEmail && !isEmail(ownerEmail)) return { ok: false, message: "That email address doesn’t look right." };
  const replyMode = form.get("reply_mode") === "owner" ? "owner" : "inbound";
  if (replyMode === "owner" && !ownerEmail) return { ok: false, message: "Add your email to get replies there." };
  try {
    await saveEmailSettings(await createClient(), { businessId, fromName, replyMode, ownerEmail: ownerEmail || null, forwardToOwner: form.get("forward_to_owner") === "on" });
    revalidatePath(`/b/${businessId}/settings/email`);
    return { ok: true, message: "Saved." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn’t save." };
  }
}

/** (prev state, form data) are passed by useActionState and unused here. */
export async function sendTestEmailAction(businessId: string): Promise<SettingsState> {
  try {
    const supabase = await createClient();
    const bp = await getCurrentBlueprint(supabase, businessId);
    // Reading settings as the user proves they're an owner/admin (RLS) before the service role sends.
    const settings = await ensureEmailSettings(supabase, businessId, bp.business.name);
    if (!settings.ownerEmail) return { ok: false, message: "Add your email above and save first." };
    const r = await sendEmail(createAdminClient(), settings, {
      to: settings.ownerEmail,
      subject: `Test email from ${settings.fromName}`,
      text: `This is how your customers will see emails from ${settings.fromName}.\n\nReply to check where replies end up.`,
      key: `test:${Date.now()}`,
    });
    return r.sent ? { ok: true, message: `Sent to ${settings.ownerEmail}.` } : { ok: false, message: r.reason };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn’t send." };
  }
}

/** Owners and admins only (checked before anything is sent to Resend). */
async function managerDb(businessId: string) {
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  const { data } = await db.from("memberships").select("role").eq("business_id", businessId).eq("user_id", (claims?.claims.sub as string) ?? "").maybeSingle();
  if (!data || !["owner", "admin"].includes(data.role)) throw new Error("Only owners and admins can change email settings.");
  return db;
}

/** Own domain: add it (shows DNS records), check it, or stop using it. */
export async function addDomainAction(businessId: string, domain: string, fromLocal: string): Promise<{ ok: boolean; message?: string }> {
  try {
    await addDomain(await managerDb(businessId), businessId, domain, fromLocal);
    revalidatePath(`/b/${businessId}/settings/email`);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn’t add the domain." };
  }
}
export async function checkDomainAction(businessId: string): Promise<{ ok: boolean; message?: string }> {
  try {
    const s = await checkDomain(await managerDb(businessId), businessId);
    revalidatePath(`/b/${businessId}/settings/email`);
    return { ok: s?.status === "verified", message: s?.status === "verified" ? "Verified — emails now go out from your domain." : "Not there yet. DNS changes can take from a few minutes to a few hours — try again in a bit." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn’t check." };
  }
}
export async function removeDomainAction(businessId: string): Promise<void> {
  await removeDomain(await managerDb(businessId), businessId);
  revalidatePath(`/b/${businessId}/settings/email`);
}

/** How their emails look (colour, logo on/off, sign-off, footer). */
export async function saveEmailStyleAction(businessId: string, style: EmailStyle): Promise<{ ok: boolean; message?: string }> {
  try {
    const db = await managerDb(businessId);
    const clean: EmailStyle = {
      ...(typeof style.accent === "string" && /^#[0-9a-f]{6}$/i.test(style.accent) ? { accent: style.accent } : {}),
      logo: style.logo !== false,
      signature: String(style.signature ?? "").slice(0, 300),
      footer: style.footer !== false,
    };
    const { error } = await db.from("business_email").update({ style: clean, updated_at: new Date().toISOString() }).eq("business_id", businessId);
    if (error) throw new Error(error.message);
    revalidatePath(`/b/${businessId}/settings/email`);
    return { ok: true, message: "Saved — new emails use this look." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn’t save." };
  }
}

/** Uploads the logo (the business's own folder) and makes it the business logo. */
export async function uploadLogoAction(businessId: string, name: string, size: number, mime: string): Promise<{ ok: boolean; message?: string; url?: string; path?: string }> {
  try {
    const db = await managerDb(businessId);
    if (!/^image\/(png|jpeg|webp)$/.test(mime)) return { ok: false, message: "Use a PNG, JPG or WebP image." };
    if (!(size > 0) || size > 5 * 1024 * 1024) return { ok: false, message: "Logos can be up to 5 MB." };
    const path = filePathFor(businessId, "brand", String(name || "logo").slice(0, 120));
    const { data, error } = await db.storage.from(FILES_BUCKET).createSignedUploadUrl(path);
    if (error || !data) return { ok: false, message: "Couldn’t start the upload." };
    return { ok: true, url: data.signedUrl, path };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn’t upload." };
  }
}
export async function setLogoAction(businessId: string, path: string, name: string): Promise<{ ok: boolean; message?: string }> {
  try {
    const db = await managerDb(businessId);
    if (!isBusinessFilePath(businessId, path)) return { ok: false, message: "Unknown file." };
    const bp = await getCurrentBlueprint(db, businessId);
    await commitChangeSet(db, businessId, { baseVersion: bp.version, source: "ui", summary: "Change the logo", ops: [{ op: "updateBusiness", business: { logo: { path, name: name.slice(0, 255) } } }] });
    revalidatePath(`/b/${businessId}`, "layout");
    return { ok: true };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn’t save the logo." };
  }
}
