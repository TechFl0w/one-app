import { days, isVideo, json, SocialError, sum, type AccountStats, type SocialProviderDef } from "./types";

/**
 * Google Business Profile: posts ("updates") on the profile, profile views, calls, direction and
 * website clicks, and reviews. Uses the platform's Google sign-in app with the business.manage
 * scope (Google must approve the project for the Business Profile APIs first).
 */

export const GBP_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/business.manage"];

const METRICS: [string, string][] = [
  ["BUSINESS_IMPRESSIONS_DESKTOP_MAPS", "Views"],
  ["BUSINESS_IMPRESSIONS_DESKTOP_SEARCH", "Views"],
  ["BUSINESS_IMPRESSIONS_MOBILE_MAPS", "Views"],
  ["BUSINESS_IMPRESSIONS_MOBILE_SEARCH", "Views"],
  ["CALL_CLICKS", "Calls"],
  ["BUSINESS_DIRECTION_REQUESTS", "Directions"],
  ["WEBSITE_CLICKS", "Website clicks"],
  ["BUSINESS_BOOKINGS", "Bookings"],
];

const ymd = (d: Date) => ({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });

async function token(body: Record<string, string>, f: typeof fetch) {
  const r = await f("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID ?? "", client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "", ...body }),
  });
  return json<{ access_token: string; refresh_token?: string; expires_in: number }>(r, "Google sign-in");
}

const auth = (t: string) => ({ authorization: `Bearer ${t}` });

/** The post's button: Book when the link is the booking page, else Learn more. */
export function callToAction(link: string | null | undefined, bookingUrl?: string | null) {
  if (!link) return undefined;
  return { actionType: bookingUrl && link.startsWith(bookingUrl) ? "BOOK" : "LEARN_MORE", url: link };
}

export const google: SocialProviderDef = {
  id: "google",
  name: "Google Business Profile",
  limits: { maxChars: 1500, needsMedia: false, maxPhotos: 1, video: false, mixed: false },
  configured: () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_BUSINESS_PROFILE !== "off"),
  secret: () => process.env.GOOGLE_CLIENT_SECRET ?? "",
  authUrl(redirectUri, state) {
    const q = new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID ?? "", redirect_uri: redirectUri, response_type: "code", scope: GBP_SCOPES.join(" "), access_type: "offline", prompt: "consent", state });
    return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
  },
  async exchange(code, redirectUri, f = fetch) {
    const t = await token({ code, redirect_uri: redirectUri, grant_type: "authorization_code" }, f);
    return { accessToken: t.access_token, refreshToken: t.refresh_token ?? null, expiresIn: t.expires_in };
  },
  async refresh(refreshToken, _a, f = fetch) {
    if (!refreshToken) throw new SocialError("Google needs connecting again", true);
    const t = await token({ refresh_token: refreshToken, grant_type: "refresh_token" }, f);
    return { accessToken: t.access_token, refreshToken, expiresIn: t.expires_in };
  },
  async accounts(t, f = fetch) {
    const accts = await json<{ accounts?: { name: string; accountName?: string }[] }>(await f("https://mybusinessaccountmanagement.googleapis.com/v1/accounts", { headers: auth(t.accessToken) }), "Your Google accounts");
    const found = [];
    for (const acc of accts.accounts ?? []) {
      const q = new URLSearchParams({ readMask: "name,title,metadata", pageSize: "100" });
      const r = await json<{ locations?: { name: string; title: string; metadata?: { mapsUri?: string; newReviewUri?: string; placeId?: string } }[] }>(
        await f(`https://mybusinessbusinessinformation.googleapis.com/v1/${acc.name}/locations?${q}`, { headers: auth(t.accessToken) }),
        "Your Google locations",
      );
      for (const l of r.locations ?? []) {
        found.push({
          externalId: `${acc.name}/${l.name}`,
          name: l.title,
          handle: null,
          pictureUrl: null,
          url: l.metadata?.mapsUri ?? null,
          accessToken: t.accessToken,
          refreshToken: t.refreshToken,
          expiresIn: t.expiresIn,
          meta: { reviewUrl: l.metadata?.newReviewUri ?? null, placeId: l.metadata?.placeId ?? null },
        });
      }
    }
    return found;
  },
  async publish(a, p, f = fetch) {
    if (p.media.some(isVideo)) throw new SocialError("Google posts take photos, not videos");
    const photo = p.media[0];
    const body = {
      languageCode: "en",
      topicType: "STANDARD",
      summary: p.text.trim(),
      ...(photo ? { media: [{ mediaFormat: "PHOTO", sourceUrl: photo.url }] } : {}),
      ...(p.link ? { callToAction: callToAction(p.link, a.meta.bookingUrl as string | undefined) } : {}),
    };
    const r = await json<{ name: string; searchUrl?: string }>(
      await f(`https://mybusiness.googleapis.com/v4/${a.externalId}/localPosts`, { method: "POST", headers: { ...auth(a.accessToken), "content-type": "application/json" }, body: JSON.stringify(body) }),
      "Google",
    );
    return { status: "done", id: r.name, url: r.searchUrl ?? null };
  },
  async stats(a, f = fetch): Promise<AccountStats> {
    const location = a.externalId.split("/").slice(2).join("/");
    const from = ymd(new Date(Date.now() - days(29)));
    const to = ymd(new Date(Date.now() - days(1)));
    const q = new URLSearchParams();
    for (const [m] of METRICS) q.append("dailyMetrics", m);
    for (const [k, v] of Object.entries({ "dailyRange.startDate.year": from.year, "dailyRange.startDate.month": from.month, "dailyRange.startDate.day": from.day, "dailyRange.endDate.year": to.year, "dailyRange.endDate.month": to.month, "dailyRange.endDate.day": to.day })) q.set(k, String(v));
    const perf = await json<{ multiDailyMetricTimeSeries?: { dailyMetricTimeSeries?: { dailyMetric: string; timeSeries?: { datedValues?: { value?: string }[] } }[] }[] }>(
      await f(`https://businessprofileperformance.googleapis.com/v1/${location}:fetchMultiDailyMetricsTimeSeries?${q}`, { headers: auth(a.accessToken) }),
      "Google",
    );
    const totals = new Map<string, number>();
    for (const group of perf.multiDailyMetricTimeSeries ?? [])
      for (const s of group.dailyMetricTimeSeries ?? []) {
        const label = METRICS.find(([m]) => m === s.dailyMetric)?.[1];
        if (label) totals.set(label, (totals.get(label) ?? 0) + sum((s.timeSeries?.datedValues ?? []).map((v) => Number(v.value ?? 0))));
      }
    const metrics = [...totals].map(([label, value]) => ({ key: label.toLowerCase().replace(/\s+/g, "_"), label, value }));
    // Reviews: the v4 API still serves the rating and count.
    try {
      const r = await f(`https://mybusiness.googleapis.com/v4/${a.externalId}/reviews?pageSize=1`, { headers: auth(a.accessToken) });
      if (r.ok) {
        const j = (await r.json()) as { averageRating?: number; totalReviewCount?: number };
        if (j.totalReviewCount != null) metrics.push({ key: "reviews", label: "Reviews", value: j.totalReviewCount });
        if (j.averageRating != null) metrics.push({ key: "rating", label: "Rating", value: Math.round(j.averageRating * 10) / 10 });
      }
    } catch {
      /* reviews are a bonus */
    }
    return { followers: null, metrics };
  },
};

/** Puts the Book button on the profile (Place Actions API), pointing at the booking page. */
export async function setBookingLink(accessToken: string, externalId: string, url: string, f: typeof fetch = fetch): Promise<void> {
  const location = externalId.split("/").slice(2).join("/");
  const base = `https://mybusinessplaceactions.googleapis.com/v1/${location}/placeActionLinks`;
  const list = await json<{ placeActionLinks?: { name: string; uri: string; placeActionType: string; providerType?: string }[] }>(await f(base, { headers: auth(accessToken) }), "Google");
  const mine = (list.placeActionLinks ?? []).find((l) => l.placeActionType === "APPOINTMENT" && l.providerType === "MERCHANT");
  if (mine?.uri === url) return;
  if (mine) {
    await json(await f(`https://mybusinessplaceactions.googleapis.com/v1/${mine.name}?updateMask=uri`, { method: "PATCH", headers: { ...auth(accessToken), "content-type": "application/json" }, body: JSON.stringify({ uri: url }) }), "Google");
    return;
  }
  await json(await f(base, { method: "POST", headers: { ...auth(accessToken), "content-type": "application/json" }, body: JSON.stringify({ uri: url, placeActionType: "APPOINTMENT", isPreferred: true }) }), "Google");
}
