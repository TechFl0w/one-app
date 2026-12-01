import { days, isVideo, json, SocialError, sum, type AccountRef, type AccountStats, type CheckResult, type FoundAccount, type GrantTokens, type PublishResult, type SocialProviderDef } from "./types";

/**
 * Facebook Pages (Facebook Login) and Instagram professional accounts (Instagram Login — no
 * Facebook Page needed). Page tokens from a long-lived user token don't expire; Instagram
 * tokens last 60 days and are refreshed before then.
 */

const V = () => process.env.META_GRAPH_VERSION ?? "v23.0";
const FB = () => `https://graph.facebook.com/${V()}`;
const IG = () => `https://graph.instagram.com/${V()}`;
const since28 = () => Math.floor((Date.now() - days(28)) / 1000);
const until = () => Math.floor(Date.now() / 1000);

/** Text with the link at the end (Instagram and TikTok don't make links clickable, but people copy them). */
export const withLink = (text: string, link?: string | null) => (link && !text.includes(link) ? `${text.trim()}\n\n${link}`.trim() : text.trim());

// ---------- Facebook Pages ----------

export const FACEBOOK_SCOPES = ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "read_insights", "business_management"];

export const facebook: SocialProviderDef = {
  id: "facebook",
  name: "Facebook Page",
  limits: { maxChars: 63_206, needsMedia: false, maxPhotos: 1, video: true, mixed: false },
  configured: () => !!(process.env.META_APP_ID && process.env.META_APP_SECRET),
  secret: () => process.env.META_APP_SECRET ?? "",
  authUrl(redirectUri, state) {
    const q = new URLSearchParams({ client_id: process.env.META_APP_ID ?? "", redirect_uri: redirectUri, state, scope: FACEBOOK_SCOPES.join(","), response_type: "code" });
    return `https://www.facebook.com/${V()}/dialog/oauth?${q}`;
  },
  async exchange(code, redirectUri, f = fetch) {
    const base = { client_id: process.env.META_APP_ID ?? "", client_secret: process.env.META_APP_SECRET ?? "" };
    const short = await json<{ access_token: string }>(await f(`${FB()}/oauth/access_token?${new URLSearchParams({ ...base, redirect_uri: redirectUri, code })}`), "Facebook sign-in");
    // A long-lived user token gives Page tokens that don't expire.
    const long = await json<{ access_token: string; expires_in?: number }>(await f(`${FB()}/oauth/access_token?${new URLSearchParams({ ...base, grant_type: "fb_exchange_token", fb_exchange_token: short.access_token })}`), "Facebook sign-in");
    return { accessToken: long.access_token, expiresIn: long.expires_in ?? null };
  },
  async accounts(t, f = fetch) {
    const r = await json<{ data: { id: string; name: string; access_token: string; link?: string; username?: string; picture?: { data?: { url?: string } } }[] }>(
      await f(`${FB()}/me/accounts?${new URLSearchParams({ fields: "id,name,access_token,link,username,picture{url}", limit: "50", access_token: t.accessToken })}`),
      "Your Facebook Pages",
    );
    return r.data.map((p) => ({ externalId: p.id, name: p.name, handle: p.username ?? null, pictureUrl: p.picture?.data?.url ?? null, url: p.link ?? `https://www.facebook.com/${p.id}`, accessToken: p.access_token, expiresIn: null }));
  },
  async publish(a, p, f = fetch) {
    const message = p.text.trim();
    const video = p.media.find(isVideo);
    const photo = p.media.find((m) => !isVideo(m));
    let id: string;
    if (video) {
      const r = await json<{ id: string }>(await f(`${FB()}/${a.externalId}/videos`, form({ file_url: video.url, description: withLink(message, p.link), access_token: a.accessToken })), "Facebook");
      id = r.id;
    } else if (photo) {
      const r = await json<{ id: string; post_id?: string }>(await f(`${FB()}/${a.externalId}/photos`, form({ url: photo.url, caption: withLink(message, p.link), access_token: a.accessToken })), "Facebook");
      id = r.post_id ?? r.id;
    } else {
      const r = await json<{ id: string }>(await f(`${FB()}/${a.externalId}/feed`, form({ message, ...(p.link ? { link: p.link } : {}), access_token: a.accessToken })), "Facebook");
      id = r.id;
    }
    return { status: "done", id, url: `https://www.facebook.com/${id}` };
  },
  async stats(a, f = fetch) {
    const page = await json<{ followers_count?: number; fan_count?: number }>(await f(`${FB()}/${a.externalId}?${new URLSearchParams({ fields: "followers_count,fan_count", access_token: a.accessToken })}`), "Facebook");
    // Meta renames Page metrics now and then: ask for each on its own, keep what answers.
    const wanted: [string, string][] = [
      ["page_impressions_unique", "Reach"],
      ["page_media_view", "Views"],
      ["page_post_engagements", "Engagements"],
      ["page_views_total", "Page visits"],
    ];
    const metrics = await insightTotals(f, (m) => `${FB()}/${a.externalId}/insights?${new URLSearchParams({ metric: m, period: "day", since: String(since28()), until: String(until()), access_token: a.accessToken })}`, wanted);
    return { followers: page.followers_count ?? page.fan_count ?? null, metrics };
  },
};

// ---------- Instagram (Instagram Login) ----------

export const INSTAGRAM_SCOPES = ["instagram_business_basic", "instagram_business_content_publish", "instagram_business_manage_insights"];

export const instagram: SocialProviderDef = {
  id: "instagram",
  name: "Instagram",
  limits: { maxChars: 2200, needsMedia: true, maxPhotos: 10, video: true, mixed: true },
  configured: () => !!(process.env.INSTAGRAM_APP_ID && process.env.INSTAGRAM_APP_SECRET),
  secret: () => process.env.INSTAGRAM_APP_SECRET ?? "",
  authUrl(redirectUri, state) {
    const q = new URLSearchParams({ client_id: process.env.INSTAGRAM_APP_ID ?? "", redirect_uri: redirectUri, response_type: "code", scope: INSTAGRAM_SCOPES.join(","), state });
    return `https://www.instagram.com/oauth/authorize?${q}`;
  },
  async exchange(code, redirectUri, f = fetch) {
    const body = new URLSearchParams({ client_id: process.env.INSTAGRAM_APP_ID ?? "", client_secret: process.env.INSTAGRAM_APP_SECRET ?? "", grant_type: "authorization_code", redirect_uri: redirectUri, code });
    const raw = await json<{ access_token?: string; user_id?: string | number; data?: { access_token: string; user_id: string | number }[] }>(await f("https://api.instagram.com/oauth/access_token", { method: "POST", body }), "Instagram sign-in");
    const short = raw.data?.[0] ?? raw;
    if (!short.access_token) throw new SocialError("Instagram sign-in: no access token came back");
    const long = await json<{ access_token: string; expires_in: number }>(
      await f(`https://graph.instagram.com/access_token?${new URLSearchParams({ grant_type: "ig_exchange_token", client_secret: process.env.INSTAGRAM_APP_SECRET ?? "", access_token: short.access_token })}`),
      "Instagram sign-in",
    );
    return { accessToken: long.access_token, expiresIn: long.expires_in, extra: { userId: String(short.user_id ?? "") } };
  },
  async accounts(t, f = fetch) {
    const me = await json<{ user_id?: string | number; id: string; username: string; name?: string; profile_picture_url?: string }>(
      await f(`${IG()}/me?${new URLSearchParams({ fields: "user_id,username,name,profile_picture_url", access_token: t.accessToken })}`),
      "Your Instagram account",
    );
    return [{ externalId: String(me.user_id ?? me.id), name: me.name || me.username, handle: me.username, pictureUrl: me.profile_picture_url ?? null, url: `https://www.instagram.com/${me.username}/`, accessToken: t.accessToken, expiresIn: t.expiresIn ?? null }];
  },
  async refresh(_r, accessToken, f = fetch) {
    const r = await json<{ access_token: string; expires_in: number }>(await f(`https://graph.instagram.com/refresh_access_token?${new URLSearchParams({ grant_type: "ig_refresh_token", access_token: accessToken })}`), "Instagram");
    return { accessToken: r.access_token, expiresIn: r.expires_in };
  },
  async publish(a, p, f = fetch) {
    if (!p.media.length) throw new SocialError("Instagram needs a photo or a video");
    const caption = withLink(p.text, p.link);
    const tok = { access_token: a.accessToken };
    const create = async (fields: Record<string, string>) => (await json<{ id: string }>(await f(`${IG()}/${a.externalId}/media`, form({ ...fields, ...tok })), "Instagram")).id;
    let container: string;
    if (p.media.length === 1) {
      const m = p.media[0];
      container = await create(isVideo(m) ? { media_type: "REELS", video_url: m.url, caption } : { image_url: m.url, caption });
    } else {
      const children: string[] = [];
      for (const m of p.media.slice(0, 10)) children.push(await create(isVideo(m) ? { media_type: "VIDEO", video_url: m.url, is_carousel_item: "true" } : { image_url: m.url, is_carousel_item: "true" }));
      container = await create({ media_type: "CAROUSEL", children: children.join(","), caption });
    }
    // Photos are ready at once; videos take a while — finish later.
    const ready = await waitForContainer(a, container, p.media.some(isVideo) ? 3 : 1, f);
    if (!ready) return { status: "processing", ref: container, note: "Instagram is processing the video" };
    return publishContainer(a, container, f);
  },
  async check(a, ref, f = fetch): Promise<CheckResult> {
    const s = await containerStatus(a, ref, f);
    if (s === "FINISHED") return publishContainer(a, ref, f);
    if (s === "ERROR" || s === "EXPIRED") return { status: "failed", error: s === "ERROR" ? "Instagram couldn’t process the video (check its format and length)" : "Instagram’s upload expired" };
    return { status: "processing", ref };
  },
  async stats(a, f = fetch) {
    const me = await json<{ followers_count?: number; media_count?: number }>(await f(`${IG()}/${a.externalId}?${new URLSearchParams({ fields: "followers_count,media_count", access_token: a.accessToken })}`), "Instagram");
    const wanted: [string, string][] = [
      ["reach", "Reach"],
      ["views", "Views"],
      ["profile_views", "Profile visits"],
      ["total_interactions", "Interactions"],
      ["website_clicks", "Link clicks"],
    ];
    const metrics = await insightTotals(f, (m) => `${IG()}/${a.externalId}/insights?${new URLSearchParams({ metric: m, period: "day", metric_type: "total_value", since: String(since28()), until: String(until()), access_token: a.accessToken })}`, wanted);
    return { followers: me.followers_count ?? null, metrics };
  },
};

async function containerStatus(a: AccountRef, id: string, f: typeof fetch): Promise<string> {
  const r = await json<{ status_code?: string }>(await f(`${IG()}/${id}?${new URLSearchParams({ fields: "status_code", access_token: a.accessToken })}`), "Instagram");
  return r.status_code ?? "IN_PROGRESS";
}

async function waitForContainer(a: AccountRef, id: string, tries: number, f: typeof fetch): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    const s = await containerStatus(a, id, f);
    if (s === "FINISHED") return true;
    if (s === "ERROR" || s === "EXPIRED") throw new SocialError("Instagram couldn’t process that file");
    if (i < tries - 1) await new Promise((r) => setTimeout(r, 3000));
  }
  return false;
}

async function publishContainer(a: AccountRef, container: string, f: typeof fetch): Promise<PublishResult> {
  const r = await json<{ id: string }>(await f(`${IG()}/${a.externalId}/media_publish`, form({ creation_id: container, access_token: a.accessToken })), "Instagram");
  const m = await json<{ permalink?: string }>(await f(`${IG()}/${r.id}?${new URLSearchParams({ fields: "permalink", access_token: a.accessToken })}`), "Instagram").catch(() => ({}) as { permalink?: string });
  return { status: "done", id: r.id, url: m.permalink ?? null };
}

/** Sums each metric's daily values (or its total_value), asking one metric at a time. */
async function insightTotals(f: typeof fetch, url: (metric: string) => string, wanted: [string, string][]): Promise<AccountStats["metrics"]> {
  const out = await Promise.all(
    wanted.map(async ([key, label]) => {
      try {
        const r = await f(url(key));
        if (!r.ok) return null;
        const j = (await r.json()) as { data?: { values?: { value?: number }[]; total_value?: { value?: number } }[] };
        const d = j.data?.[0];
        if (!d) return null;
        const value = d.total_value?.value ?? sum((d.values ?? []).map((v) => (typeof v.value === "number" ? v.value : 0)));
        return { key, label, value };
      } catch {
        return null;
      }
    }),
  );
  return out.filter((m): m is NonNullable<typeof m> => !!m);
}

export function form(v: Record<string, string>): RequestInit {
  return { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(v) };
}

export type { FoundAccount, GrantTokens };
