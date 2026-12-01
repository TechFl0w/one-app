"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getClaims } from "@/lib/auth";
import { FILES_BUCKET, filePathFor, maxBytesFor, sizeLabel } from "@/lib/files";
import { commitChangeSet, getCurrentBlueprint } from "@/server/blueprints";
import { bookingPageUrl, ensureBookingPage } from "@/server/bookingPage";
import { withListing } from "@/integrations/listings";
import { cancelPost, createPost, listAccounts, publishPost, refreshStats, removeAccount, setGoogleBookingLink, type NewPost, type SocialPost } from "@/server/social";

/** Owners and admins post and manage connections; checked as the user before the service role is used. */
async function requireManager(businessId: string) {
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const userId = (claims?.claims.sub as string | undefined) ?? "";
  const { data } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId).maybeSingle();
  if (!data || !["owner", "admin"].includes(data.role)) throw new Error("Only owners and admins can do this");
  return { supabase, userId };
}

const refresh = (businessId: string) => {
  revalidatePath(`/b/${businessId}/social`);
  revalidatePath(`/b/${businessId}/settings/integrations`);
};
const fail = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/** Where a post's photo or video is uploaded (the business's own folder). */
export async function socialMediaTarget(businessId: string, name: string, size: number, mime: string): Promise<{ path: string; url: string } | { error: string }> {
  try {
    const { supabase } = await requireManager(businessId);
    if (!/^(image|video)\//.test(mime)) return { error: "Pick a photo or a video." };
    const limit = maxBytesFor(mime);
    if (!(size > 0) || size > limit) return { error: `Files can be up to ${sizeLabel(limit)}.` };
    const path = filePathFor(businessId, "social", String(name ?? "photo").slice(0, 120));
    const { data, error } = await supabase.storage.from(FILES_BUCKET).createSignedUploadUrl(path);
    if (error || !data) return { error: "Couldn’t start the upload." };
    return { path, url: data.signedUrl };
  } catch (e) {
    return { error: fail(e) };
  }
}

export async function createSocialPost(businessId: string, input: NewPost): Promise<{ ok: boolean; post?: SocialPost; problems?: string[] }> {
  try {
    const { userId } = await requireManager(businessId);
    const r = await createPost(createAdminClient(), businessId, userId, {
      text: String(input.text ?? "").slice(0, 70_000),
      link: input.link ? String(input.link).trim().slice(0, 1000) : null,
      media: (input.media ?? []).slice(0, 35).map((m) => ({ path: String(m.path), mime: String(m.mime), name: m.name ? String(m.name).slice(0, 120) : undefined })),
      accountIds: (input.accountIds ?? []).filter((id) => /^[0-9a-f-]{36}$/i.test(id)),
      scheduledAt: input.scheduledAt || null,
    });
    refresh(businessId);
    return r.problems ? { ok: false, problems: r.problems } : { ok: true, post: r.post };
  } catch (e) {
    return { ok: false, problems: [fail(e)] };
  }
}

/** Tries the networks that failed again. */
export async function retrySocialPost(businessId: string, postId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await requireManager(businessId);
    await publishPost(createAdminClient(), businessId, postId);
    refresh(businessId);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: fail(e) };
  }
}

export async function cancelSocialPost(businessId: string, postId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await requireManager(businessId);
    const ok = await cancelPost(createAdminClient(), businessId, postId);
    refresh(businessId);
    return ok ? { ok } : { ok, error: "It already went out." };
  } catch (e) {
    return { ok: false, error: fail(e) };
  }
}

export async function refreshSocialStats(businessId: string): Promise<{ ok: boolean; errors: string[] }> {
  try {
    await requireManager(businessId);
    const admin = createAdminClient();
    const accounts = await listAccounts(admin, businessId);
    const out = await Promise.all(accounts.map((a) => refreshStats(admin, businessId, a.id)));
    refresh(businessId);
    return { ok: true, errors: out.flatMap((r) => (r.error ? [r.error] : [])) };
  } catch (e) {
    return { ok: false, errors: [fail(e)] };
  }
}

export async function disconnectSocial(businessId: string, accountId: string) {
  await requireManager(businessId);
  await removeAccount(createAdminClient(), businessId, accountId);
  refresh(businessId);
}

/** Google: put the Book button on the profile (and tick it off), using the booking page. */
export async function addGoogleBookButton(businessId: string, accountId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const { supabase } = await requireManager(businessId);
    const bp = await getCurrentBlueprint(supabase, businessId);
    if (!bp.scheduling) return { ok: false, error: "Set up online booking first." };
    const page = await ensureBookingPage(supabase, businessId, bp.business.name);
    if (!page.enabled) return { ok: false, error: "Turn your booking page on first (Settings › Online booking)." };
    await setGoogleBookingLink(createAdminClient(), businessId, accountId, bookingPageUrl(page.slug));
    if (!bp.business.listings?.google) {
      await commitChangeSet(supabase, businessId, { baseVersion: bp.version, source: "ui", summary: "Book button added on Google", ops: [{ op: "updateBusiness", business: { listings: withListing(bp, "google", true) } }] });
    }
    refresh(businessId);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: fail(e) };
  }
}

/** Google: use the profile's own review link for review requests. */
export async function applyGoogleReviewLink(businessId: string, accountId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const { supabase } = await requireManager(businessId);
    const acc = (await listAccounts(createAdminClient(), businessId)).find((a) => a.id === accountId);
    const reviewUrl = acc?.meta.reviewUrl;
    if (!reviewUrl || !/^https:\/\/\S+$/.test(reviewUrl)) return { ok: false, error: "Google didn’t give a review link for this profile." };
    const bp = await getCurrentBlueprint(supabase, businessId);
    if (bp.business.reviewUrl !== reviewUrl) {
      await commitChangeSet(supabase, businessId, { baseVersion: bp.version, source: "ui", summary: "Use the Google review link", ops: [{ op: "updateBusiness", business: { reviewUrl } }] });
    }
    revalidatePath(`/b/${businessId}`, "layout");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: fail(e) };
  }
}
