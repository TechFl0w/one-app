"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { tenantDb } from "@/lib/supabase/tenant";
import { commitChangeSet, getCurrentBlueprint } from "@/server/blueprints";
import { chooseAudience, removeConnection, setAudienceMode, syncAll } from "@/server/mailchimp";
import { contactSource } from "@/integrations/mailchimp";
import { withListing, type Listing } from "@/integrations/listings";
import { getClaims } from "@/lib/auth";
import { disconnectInstagram, syncInstagram } from "@/server/instagram";
import { disconnectFacebookPage, syncFacebookPage } from "@/server/facebookPage";
import { publishSocialPost, type PostResult, type PostTarget } from "@/server/socialPost";
import { FILES_BUCKET, filePathFor, MAX_FILE_BYTES, sizeLabel } from "@/lib/files";

/** Owners/admins only — checked as the user before the service role touches the connection. */
async function requireManager(businessId: string) {
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const uid = claims?.claims.sub as string | undefined;
  const { data } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", uid ?? "").maybeSingle();
  if (!data || !["owner", "admin"].includes(data.role)) throw new Error("Only owners and admins can change integrations");
  return { supabase };
}

const page = (businessId: string) => `/b/${businessId}/settings/integrations/marketing`;
const back = (businessId: string, msg: string, anchor: string): never => redirect(`${page(businessId)}?mailchimp=${encodeURIComponent(msg)}#${anchor}`);

export async function chooseMailchimpAudience(businessId: string, form: FormData) {
  await requireManager(businessId);
  const listId = String(form.get("list") ?? "");
  try {
    await chooseAudience(tenantDb(businessId), businessId, listId);
  } catch (e) {
    back(businessId, `error:${e instanceof Error ? e.message : "Couldn’t save"}`, "mailchimp");
  }
  revalidatePath(page(businessId));
}

export async function setMailchimpMode(businessId: string, form: FormData) {
  await requireManager(businessId);
  const mode = form.get("mode") === "everyone" ? "everyone" : "consent";
  // Sending to everyone needs the owner to say they have permission.
  if (mode === "everyone" && form.get("confirm") !== "on") back(businessId, "error:Tick the box to confirm you have permission to email everyone.", "mailchimp");
  await setAudienceMode(tenantDb(businessId), businessId, mode);
  revalidatePath(page(businessId));
}

export async function syncMailchimpNow(businessId: string) {
  const { supabase } = await requireManager(businessId);
  const bp = await getCurrentBlueprint(supabase, businessId);
  let msg: string;
  try {
    const r = await syncAll(tenantDb(businessId), bp, businessId);
    msg = r.errors.length ? `error:${r.errors[0]}` : `synced:${r.sent}:${r.skipped}`;
  } catch (e) {
    msg = `error:${e instanceof Error ? e.message.slice(0, 300) : "Couldn’t reach Mailchimp"}`;
  }
  back(businessId, msg, "mailchimp");
}

export async function disconnectMailchimp(businessId: string) {
  await requireManager(businessId);
  await removeConnection(tenantDb(businessId), businessId);
  revalidatePath(page(businessId));
}

/** Adds an "OK to email offers" tick box to the clients table, through a change set (undoable). */
export async function addMarketingConsentField(businessId: string) {
  const { supabase } = await requireManager(businessId);
  const bp = await getCurrentBlueprint(supabase, businessId);
  const src = contactSource(bp);
  if (!src || src.consent) return;
  const table = bp.tables.find((t) => t.id === src.table);
  let id = "fld_marketing_ok";
  for (let i = 2; table?.fields.some((f) => f.id === id); i++) id = `fld_marketing_ok_${i}`;
  await commitChangeSet(supabase, businessId, {
    baseVersion: bp.version,
    source: "ui",
    summary: `Add “OK to email offers” to ${src.label}`,
    ops: [{ op: "addField", tableId: src.table, field: { id, label: "OK to email offers", type: "checkbox", description: "Tick only when the client agreed to get news and offers by email." } }],
  });
  revalidatePath(`/b/${businessId}`, "layout");
}

/** "I've added the booking link" on Google / Instagram / Facebook (or un-ticking it). */
export async function setListingDone(businessId: string, which: Listing, done: boolean): Promise<{ ok: boolean; error?: string }> {
  try {
    if (!["google", "instagram", "facebook"].includes(which)) return { ok: false, error: "Unknown listing" };
    const { supabase } = await requireManager(businessId);
    const bp = await getCurrentBlueprint(supabase, businessId);
    const name = which === "google" ? "Google" : which === "instagram" ? "Instagram" : "Facebook";
    await commitChangeSet(supabase, businessId, {
      baseVersion: bp.version,
      source: "ui",
      summary: done ? `Booking link added on ${name}` : `Booking link not on ${name} yet`,
      ops: [{ op: "updateBusiness", business: { listings: withListing(bp, which, done) } }],
    });
    revalidatePath(page(businessId));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn’t save" };
  }
}

/** The Google review link review requests send clients to (same value as in Online booking settings). */
export async function saveReviewLink(businessId: string, _prev: { ok?: boolean; message?: string }, form: FormData): Promise<{ ok?: boolean; message?: string }> {
  try {
    const { supabase } = await requireManager(businessId);
    const reviewUrl = String(form.get("review_url") ?? "").trim();
    if (!/^https:\/\/\S+$/.test(reviewUrl) || reviewUrl.length > 500) return { ok: false, message: "Paste the full link, starting with https://" };
    const bp = await getCurrentBlueprint(supabase, businessId);
    if (reviewUrl !== bp.business.reviewUrl) {
      await commitChangeSet(supabase, businessId, { baseVersion: bp.version, source: "ui", summary: "Set review link", ops: [{ op: "updateBusiness", business: { reviewUrl } }] });
    }
    revalidatePath(`/b/${businessId}`, "layout");
    return { ok: true, message: "Saved. Review requests will send clients here." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn’t save" };
  }
}

/** Removes the Instagram account from Tailor Waves. Nothing changes on Instagram. */
export async function disconnectInstagramAccount(businessId: string) {
  await requireManager(businessId);
  await disconnectInstagram(tenantDb(businessId), businessId);
  revalidatePath(page(businessId));
}

/** Reads the latest posts, stories and their stats now, instead of waiting for the hourly job. */
export async function syncInstagramNow(businessId: string) {
  await requireManager(businessId);
  let msg = "synced";
  try {
    const r = await syncInstagram(tenantDb(businessId), businessId);
    if (r.error) msg = `error:${r.error}`;
  } catch (e) {
    msg = `error:${e instanceof Error ? e.message.slice(0, 300) : "Couldn’t reach Instagram"}`;
  }
  redirect(`/b/${businessId}/instagram?msg=${encodeURIComponent(msg)}`);
}

export async function disconnectFacebookPageAccount(businessId: string) {
  await requireManager(businessId);
  await disconnectFacebookPage(tenantDb(businessId), businessId);
  revalidatePath(page(businessId));
}

/** Reads the Page's latest posts and their stats now, instead of waiting for the hourly job. */
export async function syncFacebookPageNow(businessId: string) {
  await requireManager(businessId);
  let msg = "synced";
  try {
    const r = await syncFacebookPage(tenantDb(businessId), businessId);
    if (r.error) msg = `error:${r.error}`;
  } catch (e) {
    msg = `error:${e instanceof Error ? e.message.slice(0, 300) : "Couldn’t reach Facebook"}`;
  }
  redirect(`/b/${businessId}/facebook?msg=${encodeURIComponent(msg)}`);
}

/** Where a New post photo is uploaded (the business's own folder), owners and admins only. */
export async function socialPhotoTarget(businessId: string, name: string, size: number, mime: string): Promise<{ path: string; url: string } | { error: string }> {
  try {
    const { supabase } = await requireManager(businessId);
    if (mime !== "image/jpeg") return { error: "Pick a photo." };
    if (!(size > 0) || size > MAX_FILE_BYTES) return { error: `Photos can be up to ${sizeLabel(MAX_FILE_BYTES)}.` };
    const path = filePathFor(businessId, "social", String(name ?? "photo.jpg").slice(0, 120));
    const { data, error } = await supabase.storage.from(FILES_BUCKET).createSignedUploadUrl(path);
    if (error || !data) return { error: "Couldn’t start the upload." };
    return { path, url: data.signedUrl };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn’t start the upload." };
  }
}

/** New post: sends it now to the picked places. Pressing Post is the owner's go-ahead. */
export async function publishPost(businessId: string, v: { text: string; link?: string | null; photoPath?: string | null; targets: PostTarget[] }): Promise<{ results?: Partial<Record<PostTarget, PostResult>>; error?: string }> {
  try {
    await requireManager(businessId);
    const { data: claims } = await getClaims();
    const r = await publishSocialPost(tenantDb(businessId), businessId, { ...v, userId: (claims?.claims.sub as string) ?? null });
    revalidatePath(`/b/${businessId}/post`);
    return { results: r.results };
  } catch (e) {
    return { error: e instanceof Error ? e.message.slice(0, 400) : "Couldn’t post" };
  }
}
