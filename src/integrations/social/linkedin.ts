import { isVideo, json, SocialError, type AccountRef, type FoundAccount, type SocialProviderDef } from "./types";

/**
 * LinkedIn: posts to the owner's own profile (Share on LinkedIn, open to every app) and, once
 * LinkedIn approves the Community Management API (LINKEDIN_PAGES=on), to company pages they
 * administer, with page followers and post stats. Tokens last 60 days.
 */

const pagesOn = () => process.env.LINKEDIN_PAGES === "on";
export const linkedinScopes = () => ["openid", "profile", "w_member_social", ...(pagesOn() ? ["r_organization_social", "w_organization_social", "rw_organization_admin"] : [])];
const VERSION = () => process.env.LINKEDIN_VERSION ?? "202510";
const rest = (t: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${t}`, "LinkedIn-Version": VERSION(), "X-Restli-Protocol-Version": "2.0.0", ...extra });

/** LinkedIn's post text format reserves these characters; unescaped, the post fails or loses text. */
export const escapeCommentary = (s: string) => s.replace(/[\\|{}@[\]()<>#*_~]/g, (c) => `\\${c}`);

async function uploadImage(a: AccountRef, author: string, bytes: ArrayBuffer, f: typeof fetch): Promise<string> {
  const init = await json<{ value: { uploadUrl: string; image: string } }>(
    await f("https://api.linkedin.com/rest/images?action=initializeUpload", { method: "POST", headers: rest(a.accessToken, { "content-type": "application/json" }), body: JSON.stringify({ initializeUploadRequest: { owner: author } }) }),
    "LinkedIn",
  );
  const put = await f(init.value.uploadUrl, { method: "PUT", headers: { authorization: `Bearer ${a.accessToken}` }, body: bytes });
  if (!put.ok) throw new SocialError(`LinkedIn: the photo upload failed (${put.status})`);
  return init.value.image;
}

export const linkedin: SocialProviderDef = {
  id: "linkedin",
  name: "LinkedIn",
  limits: { maxChars: 3000, needsMedia: false, maxPhotos: 1, video: false, mixed: false },
  configured: () => !!(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET),
  secret: () => process.env.LINKEDIN_CLIENT_SECRET ?? "",
  authUrl(redirectUri, state) {
    const q = new URLSearchParams({ response_type: "code", client_id: process.env.LINKEDIN_CLIENT_ID ?? "", redirect_uri: redirectUri, state, scope: linkedinScopes().join(" ") });
    return `https://www.linkedin.com/oauth/v2/authorization?${q}`;
  },
  async exchange(code, redirectUri, f = fetch) {
    const r = await f("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: process.env.LINKEDIN_CLIENT_ID ?? "", client_secret: process.env.LINKEDIN_CLIENT_SECRET ?? "" }),
    });
    const t = await json<{ access_token: string; expires_in: number; refresh_token?: string; refresh_token_expires_in?: number }>(r, "LinkedIn sign-in");
    return { accessToken: t.access_token, expiresIn: t.expires_in, refreshToken: t.refresh_token ?? null, refreshExpiresIn: t.refresh_token_expires_in ?? null };
  },
  async refresh(refreshToken, _a, f = fetch) {
    if (!refreshToken) throw new SocialError("LinkedIn sign-ins last 60 days — connect again", true);
    const r = await f("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: process.env.LINKEDIN_CLIENT_ID ?? "", client_secret: process.env.LINKEDIN_CLIENT_SECRET ?? "" }),
    });
    const t = await json<{ access_token: string; expires_in: number; refresh_token?: string; refresh_token_expires_in?: number }>(r, "LinkedIn");
    return { accessToken: t.access_token, expiresIn: t.expires_in, refreshToken: t.refresh_token ?? refreshToken, refreshExpiresIn: t.refresh_token_expires_in ?? null };
  },
  async accounts(t, f = fetch) {
    const me = await json<{ sub: string; name?: string; picture?: string }>(await f("https://api.linkedin.com/v2/userinfo", { headers: { authorization: `Bearer ${t.accessToken}` } }), "Your LinkedIn profile");
    const common = { accessToken: t.accessToken, refreshToken: t.refreshToken, expiresIn: t.expiresIn, refreshExpiresIn: t.refreshExpiresIn };
    const out: FoundAccount[] = [{ externalId: `urn:li:person:${me.sub}`, name: me.name ?? "LinkedIn profile", handle: null, pictureUrl: me.picture ?? null, url: "https://www.linkedin.com/in/me/", meta: { kind: "person" }, ...common }];
    if (!pagesOn()) return out;
    try {
      const acls = await json<{ elements?: { organization: string }[] }>(
        await f("https://api.linkedin.com/rest/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED", { headers: rest(t.accessToken) }),
        "Your LinkedIn pages",
      );
      for (const e of acls.elements ?? []) {
        const id = e.organization.split(":").pop();
        const org = await json<{ localizedName?: string; vanityName?: string }>(await f(`https://api.linkedin.com/rest/organizations/${id}`, { headers: rest(t.accessToken) }), "LinkedIn page").catch(() => ({}) as { localizedName?: string; vanityName?: string });
        out.push({ externalId: e.organization, name: org.localizedName ?? "LinkedIn page", handle: org.vanityName ?? null, pictureUrl: null, url: org.vanityName ? `https://www.linkedin.com/company/${org.vanityName}/` : null, meta: { kind: "organization" }, ...common });
      }
    } catch {
      /* no pages, or not approved yet: the profile still works */
    }
    return out;
  },
  async publish(a, p, f = fetch) {
    if (p.media.some(isVideo)) throw new SocialError("LinkedIn posts from here take photos for now, not videos");
    const author = a.externalId;
    const photo = p.media[0];
    const image = photo?.fetchBytes ? await uploadImage(a, author, await photo.fetchBytes(), f) : null;
    const text = p.link && !p.text.includes(p.link) ? `${p.text.trim()}\n\n${p.link}` : p.text.trim();
    const body = {
      author,
      commentary: escapeCommentary(text),
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
      ...(image ? { content: { media: { id: image } } } : {}),
    };
    const r = await f("https://api.linkedin.com/rest/posts", { method: "POST", headers: rest(a.accessToken, { "content-type": "application/json" }), body: JSON.stringify(body) });
    if (!r.ok) await json(r, "LinkedIn");
    const id = r.headers.get("x-restli-id") ?? r.headers.get("x-linkedin-id") ?? "";
    return { status: "done", id, url: id ? `https://www.linkedin.com/feed/update/${id}/` : null };
  },
  async stats(a, f = fetch) {
    if (!a.externalId.startsWith("urn:li:organization:")) return { followers: null, metrics: [], note: "LinkedIn doesn’t share stats for personal profiles — connect your company page for them." };
    const urn = encodeURIComponent(a.externalId);
    const size = await json<{ firstDegreeSize?: number }>(await f(`https://api.linkedin.com/rest/networkSizes/${urn}?edgeType=COMPANY_FOLLOWED_BY_MEMBER`, { headers: rest(a.accessToken) }), "LinkedIn");
    const metrics = [];
    try {
      const s = await json<{ elements?: { totalShareStatistics?: { impressionCount?: number; uniqueImpressionsCount?: number; clickCount?: number; likeCount?: number; commentCount?: number; shareCount?: number } }[] }>(
        await f(`https://api.linkedin.com/rest/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=${urn}`, { headers: rest(a.accessToken) }),
        "LinkedIn",
      );
      const t = s.elements?.[0]?.totalShareStatistics;
      if (t) {
        metrics.push({ key: "impressions", label: "Impressions", value: t.impressionCount ?? 0 });
        metrics.push({ key: "clicks", label: "Clicks", value: t.clickCount ?? 0 });
        metrics.push({ key: "interactions", label: "Interactions", value: (t.likeCount ?? 0) + (t.commentCount ?? 0) + (t.shareCount ?? 0) });
      }
    } catch {
      /* followers still show */
    }
    return { followers: size.firstDegreeSize ?? null, metrics, note: "LinkedIn page stats cover all time." };
  },
};
