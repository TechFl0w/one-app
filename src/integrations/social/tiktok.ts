import { isVideo, json, SocialError, sum, type AccountRef, type CheckResult, type SocialProviderDef } from "./types";
import { withLink } from "./meta";

/**
 * TikTok: Login Kit + Content Posting API (direct post, pulled from our own domain, which must be
 * verified in the TikTok developer portal). Until TikTok audits the app, posts can only be
 * private ("Only me") — we use the most public option TikTok offers the account.
 */

export const TIKTOK_SCOPES = ["user.info.basic", "user.info.profile", "user.info.stats", "video.list", "video.publish"];
const API = "https://open.tiktokapis.com/v2";

async function tokenCall(body: Record<string, string>, f: typeof fetch) {
  const r = await f(`${API}/oauth/token/`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_key: process.env.TIKTOK_CLIENT_KEY ?? "", client_secret: process.env.TIKTOK_CLIENT_SECRET ?? "", ...body }),
  });
  return json<{ access_token: string; refresh_token: string; expires_in: number; refresh_expires_in: number; open_id: string }>(r, "TikTok sign-in");
}

/** TikTok wraps every answer in {data, error: {code: "ok"}}. */
async function tt<T>(r: Response, what: string): Promise<T> {
  const body = (await r.json().catch(() => ({}))) as { data?: T; error?: { code?: string; message?: string } };
  if (r.ok && (!body.error || body.error.code === "ok")) return body.data as T;
  const code = body.error?.code ?? "";
  throw new SocialError(`${what}: ${body.error?.message || code || r.status}`, r.status === 401 || code === "access_token_invalid" || code === "scope_not_authorized");
}

const post = (a: AccountRef, path: string, body: unknown, f: typeof fetch) =>
  f(`${API}${path}`, { method: "POST", headers: { authorization: `Bearer ${a.accessToken}`, "content-type": "application/json; charset=UTF-8" }, body: JSON.stringify(body) });

/** The most public privacy level the account may use. */
export function pickPrivacy(options: string[]): string {
  for (const p of ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY"]) if (options.includes(p)) return p;
  return options[0] ?? "SELF_ONLY";
}

export const tiktok: SocialProviderDef = {
  id: "tiktok",
  name: "TikTok",
  limits: { maxChars: 2200, needsMedia: true, maxPhotos: 35, video: true, mixed: false },
  configured: () => !!(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET),
  secret: () => process.env.TIKTOK_CLIENT_SECRET ?? "",
  authUrl(redirectUri, state) {
    const q = new URLSearchParams({ client_key: process.env.TIKTOK_CLIENT_KEY ?? "", scope: TIKTOK_SCOPES.join(","), response_type: "code", redirect_uri: redirectUri, state });
    return `https://www.tiktok.com/v2/auth/authorize/?${q}`;
  },
  async exchange(code, redirectUri, f = fetch) {
    const t = await tokenCall({ code, grant_type: "authorization_code", redirect_uri: redirectUri }, f);
    return { accessToken: t.access_token, refreshToken: t.refresh_token, expiresIn: t.expires_in, refreshExpiresIn: t.refresh_expires_in, extra: { openId: t.open_id } };
  },
  async refresh(refreshToken, _a, f = fetch) {
    if (!refreshToken) throw new SocialError("TikTok needs connecting again", true);
    const t = await tokenCall({ refresh_token: refreshToken, grant_type: "refresh_token" }, f);
    return { accessToken: t.access_token, refreshToken: t.refresh_token, expiresIn: t.expires_in, refreshExpiresIn: t.refresh_expires_in };
  },
  async accounts(t, f = fetch) {
    const d = await tt<{ user: { open_id: string; display_name?: string; username?: string; avatar_url?: string; profile_deep_link?: string } }>(
      await f(`${API}/user/info/?fields=open_id,display_name,username,avatar_url,profile_deep_link`, { headers: { authorization: `Bearer ${t.accessToken}` } }),
      "Your TikTok account",
    );
    const u = d.user;
    return [{ externalId: u.open_id ?? t.extra?.openId ?? "", name: u.display_name || u.username || "TikTok", handle: u.username ?? null, pictureUrl: u.avatar_url ?? null, url: u.username ? `https://www.tiktok.com/@${u.username}` : u.profile_deep_link ?? null, accessToken: t.accessToken, refreshToken: t.refreshToken, expiresIn: t.expiresIn, refreshExpiresIn: t.refreshExpiresIn }];
  },
  async publish(a, p, f = fetch) {
    if (!p.media.length) throw new SocialError("TikTok needs a video or photos");
    const info = await tt<{ privacy_level_options?: string[]; max_video_post_duration_sec?: number }>(await post(a, "/post/publish/creator_info/query/", {}, f), "TikTok");
    const privacy = pickPrivacy(info.privacy_level_options ?? []);
    const caption = withLink(p.text, p.link);
    const video = p.media.find(isVideo);
    const d = video
      ? await tt<{ publish_id: string }>(
          await post(a, "/post/publish/video/init/", { post_info: { title: caption.slice(0, 2200), privacy_level: privacy, disable_comment: false, disable_duet: false, disable_stitch: false }, source_info: { source: "PULL_FROM_URL", video_url: video.url } }, f),
          "TikTok",
        )
      : await tt<{ publish_id: string }>(
          await post(
            a,
            "/post/publish/content/init/",
            {
              post_info: { title: caption.split("\n")[0].slice(0, 90), description: caption.slice(0, 4000), privacy_level: privacy, disable_comment: false, auto_add_music: true },
              source_info: { source: "PULL_FROM_URL", photo_cover_index: 0, photo_images: p.media.slice(0, 35).map((m) => m.url) },
              post_mode: "DIRECT_POST",
              media_type: "PHOTO",
            },
            f,
          ),
          "TikTok",
        );
    const note = privacy === "SELF_ONLY" ? "Posted as private (“Only me”) until TikTok approves this app for public posts" : undefined;
    return { status: "processing", ref: d.publish_id, note };
  },
  async check(a, ref, f = fetch): Promise<CheckResult> {
    const d = await tt<{ status: string; fail_reason?: string; publicaly_available_post_id?: (string | number)[] }>(await post(a, "/post/publish/status/fetch/", { publish_id: ref }, f), "TikTok");
    if (d.status === "PUBLISH_COMPLETE") {
      const id = String(d.publicaly_available_post_id?.[0] ?? ref);
      return { status: "done", id, url: d.publicaly_available_post_id?.length ? `https://www.tiktok.com/video/${id}` : null };
    }
    if (d.status === "FAILED") return { status: "failed", error: `TikTok: ${d.fail_reason ?? "the post failed"}` };
    return { status: "processing", ref };
  },
  async stats(a, f = fetch) {
    const d = await tt<{ user: { follower_count?: number; likes_count?: number; video_count?: number } }>(
      await f(`${API}/user/info/?fields=follower_count,likes_count,video_count`, { headers: { authorization: `Bearer ${a.accessToken}` } }),
      "TikTok",
    );
    const metrics = [];
    if (d.user.likes_count != null) metrics.push({ key: "likes", label: "Likes (all time)", value: d.user.likes_count });
    try {
      const since = Date.now() / 1000 - 28 * 86400;
      const v = await tt<{ videos?: { create_time: number; view_count?: number; like_count?: number; comment_count?: number; share_count?: number }[] }>(
        await post(a, "/video/list/?fields=id,create_time,view_count,like_count,comment_count,share_count", { max_count: 20 }, f),
        "TikTok",
      );
      const recent = (v.videos ?? []).filter((x) => x.create_time >= since);
      metrics.push({ key: "views", label: "Views on new videos", value: sum(recent.map((x) => x.view_count)) });
      metrics.push({ key: "interactions", label: "Interactions", value: sum(recent.flatMap((x) => [x.like_count, x.comment_count, x.share_count])) });
    } catch {
      /* video list is optional */
    }
    return { followers: d.user.follower_count ?? null, metrics };
  },
};
