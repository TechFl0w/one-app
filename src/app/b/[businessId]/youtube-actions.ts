"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { tenantDb } from "@/lib/supabase/tenant";
import { getClaims } from "@/lib/auth";
import { cancelPost, disconnectYoutube, hideComment, markCommentsDone, replyComment, syncYoutubeNow } from "@/server/youtube";

/** Owners/admins only — checked as the user before the service role touches the channel. */
async function requireManager(businessId: string) {
  const supabase = await createClient();
  const { data: claims } = await getClaims();
  const uid = claims?.claims.sub as string | undefined;
  const { data } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", uid ?? "").maybeSingle();
  if (!data || !["owner", "admin"].includes(data.role)) throw new Error("Only owners and admins can manage YouTube");
}

const settings = (businessId: string) => `/b/${businessId}/settings/integrations/youtube`;
const inbox = (businessId: string) => `/b/${businessId}/youtube`;
const fail = (e: unknown) => encodeURIComponent(e instanceof Error ? e.message.slice(0, 300) : "Something went wrong");

export async function syncYoutube(businessId: string) {
  await requireManager(businessId);
  let msg: string;
  try {
    const r = await syncYoutubeNow(tenantDb(businessId), businessId);
    msg = r.error ? `error:${r.error}` : "synced";
  } catch (e) {
    msg = `error:${e instanceof Error ? e.message.slice(0, 300) : "Couldn’t reach YouTube"}`;
  }
  redirect(`${settings(businessId)}?youtube=${encodeURIComponent(msg)}`);
}

export async function disconnectYoutubeChannel(businessId: string) {
  await requireManager(businessId);
  await disconnectYoutube(tenantDb(businessId), businessId);
  revalidatePath(settings(businessId));
  revalidatePath(`/b/${businessId}/settings/integrations/marketing`);
}

/** The owner typed the reply and pressed Reply: it goes out as the channel. */
export async function replyToYoutubeComment(businessId: string, commentId: string, form: FormData) {
  await requireManager(businessId);
  const text = String(form.get("text") ?? "").trim();
  if (!text) return;
  try {
    await replyComment(tenantDb(businessId), businessId, commentId, text);
  } catch (e) {
    redirect(`${inbox(businessId)}?error=${fail(e)}`);
  }
  revalidatePath(inbox(businessId));
}

export async function hideYoutubeComment(businessId: string, commentId: string) {
  await requireManager(businessId);
  try {
    await hideComment(tenantDb(businessId), businessId, commentId);
  } catch (e) {
    redirect(`${inbox(businessId)}?error=${fail(e)}`);
  }
  revalidatePath(inbox(businessId));
}

export async function markYoutubeCommentDone(businessId: string, commentId: string) {
  await requireManager(businessId);
  await markCommentsDone(tenantDb(businessId), businessId, [commentId]);
  revalidatePath(inbox(businessId));
}

export async function cancelYoutubeUpload(businessId: string, postId: string) {
  await requireManager(businessId);
  try {
    await cancelPost(tenantDb(businessId), postId);
  } catch (e) {
    redirect(`${inbox(businessId)}?error=${fail(e)}`);
  }
  revalidatePath(inbox(businessId));
}
