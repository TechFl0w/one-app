import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FILES_BUCKET, isBusinessFilePath } from "@/lib/files";
import { MetaError } from "@/integrations/metaLogin";
import { instagramCaption, postProblems, publishToInstagram, publishToPage, type Published } from "@/integrations/metaPublish";

/**
 * "New post": one text (and photo) sent to the business's Facebook Page, Instagram account or both,
 * right away, and kept in meta_posts with what each place said. Only after the owner pressed Post.
 * Every call goes through tenantDb(businessId).
 */

export type PostTarget = "facebook" | "instagram";
export type PostResult = { ok: true; id: string; url: string | null } | { ok: false; error: string };
export type SocialPostInput = { text: string; link?: string | null; photoPath?: string | null; targets: PostTarget[]; userId?: string | null };

type Conn = { id: string; business_id: string; account_id: string; platform: PostTarget; account_name: string | null; account_handle: string | null };

export async function postTargets(db: SupabaseClient, businessId: string): Promise<{ facebook: string | null; instagram: string | null }> {
  const { data } = await db.from("social_connections").select("platform, account_name, account_handle").eq("business_id", businessId).eq("status", "ok").in("platform", ["facebook", "instagram"]);
  const by = (p: PostTarget) => (data ?? []).find((r) => r.platform === p);
  const fb = by("facebook");
  const ig = by("instagram");
  return { facebook: fb ? (fb.account_name ?? "your Page") : null, instagram: ig ? (ig.account_handle ?? ig.account_name ?? "your account") : null };
}

const why = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e);
  if (e instanceof MetaError && (e.code === 10 || e.code === 200)) return `Meta didn’t allow it: ${m}. Connect again and allow everything.`;
  return m.slice(0, 300);
};

/** Sends the post to each picked place. One place failing doesn't stop the other. */
export async function publishSocialPost(db: SupabaseClient, businessId: string, input: SocialPostInput): Promise<{ id: string; results: Partial<Record<PostTarget, PostResult>> }> {
  const targets = [...new Set(input.targets)].filter((t): t is PostTarget => t === "facebook" || t === "instagram");
  const text = (input.text ?? "").trim();
  const link = input.link?.trim() || null;
  const photoPath = input.photoPath || null;
  if (photoPath && !isBusinessFilePath(businessId, photoPath)) throw new Error("That photo isn’t one of this business’s files.");
  const problems = postProblems({ text, link, photo: !!photoPath, facebook: targets.includes("facebook"), instagram: targets.includes("instagram") });
  if (problems.length) throw new Error(problems.join(" "));

  const { data: conns } = await db.from("social_connections").select("id, business_id, account_id, platform, account_name, account_handle").eq("business_id", businessId).eq("status", "ok").in("platform", targets);
  let photoUrl: string | null = null;
  if (photoPath) {
    // Meta fetches the photo while the call runs; the link works for 15 minutes.
    const { data, error } = await db.storage.from(FILES_BUCKET).createSignedUrl(photoPath, 15 * 60);
    if (error || !data?.signedUrl) throw new Error("The photo can’t be found any more — add it again.");
    photoUrl = data.signedUrl;
  }

  const results: Partial<Record<PostTarget, PostResult>> = {};
  for (const t of targets) {
    const c = (conns ?? []).find((r) => r.platform === t) as Conn | undefined;
    if (!c) {
      results[t] = { ok: false, error: t === "facebook" ? "No Facebook Page is connected." : "Instagram isn’t connected." };
      continue;
    }
    try {
      const { data: token, error } = await db.rpc("social_token", { p_business_id: businessId, p_connection: c.id });
      if (error || !token) throw new Error("The access is missing — connect again.");
      let p: Published;
      if (t === "facebook") p = await publishToPage(c.account_id, token as string, { text, link, photoUrl });
      else p = await publishToInstagram(c.account_id, token as string, { caption: instagramCaption(text, link), photoUrl: photoUrl! });
      results[t] = { ok: true, id: p.id, url: p.url };
    } catch (e) {
      results[t] = { ok: false, error: why(e) };
    }
  }

  const okCount = Object.values(results).filter((r) => r?.ok).length;
  const status = okCount === targets.length ? "posted" : okCount ? "partial" : "failed";
  const { data, error } = await db
    .from("meta_posts")
    .insert({ business_id: businessId, message: text, link, photo_path: photoPath, targets, results, status, created_by: input.userId ?? null })
    .select("id")
    .single();
  if (error || !data) throw new Error(`Posted, but couldn’t keep a record: ${error?.message ?? "no row"}`);
  return { id: data.id as string, results };
}

export type SocialPostRow = { id: string; message: string; link: string | null; targets: PostTarget[]; results: Partial<Record<PostTarget, PostResult>>; status: string; createdAt: string };

export async function listSocialPosts(db: SupabaseClient, businessId: string, limit = 20): Promise<SocialPostRow[]> {
  const { data } = await db.from("meta_posts").select("id, message, link, targets, results, status, created_at").eq("business_id", businessId).order("created_at", { ascending: false }).limit(limit);
  return (data ?? []).map((r) => ({ id: r.id, message: r.message, link: r.link, targets: r.targets as PostTarget[], results: (r.results ?? {}) as SocialPostRow["results"], status: r.status, createdAt: r.created_at }));
}
