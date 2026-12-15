import type { SiteTracking } from "@/schema/blueprint";

/**
 * Where a lead or booking came from (the ad click and campaign tags), and the events the server
 * sends to Meta (Conversions API) and TikTok (Events API) about it. Pure: the browser collects the
 * tags (components/site/visit.ts › visitTags), the server saves and sends (server/adEvents.ts).
 *
 * What may go to an ad platform: the event, its time and id (so the platform counts it once even
 * when the browser pixel also sent it), the page, the ad's own click id, the platform's own browser
 * id (_fbp / _ttp) and the browser's user agent. Never a name, email or phone number. Nothing is
 * sent unless the visitor accepted cookies, or the owner turned the question off.
 */

export const CLICK_IDS = ["gclid", "gbraid", "wbraid", "fbclid", "ttclid"] as const;
export type ClickId = (typeof CLICK_IDS)[number];
export const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign"] as const;
export type AdKind = "lead" | "booking";
export type AdPlatform = "meta" | "tiktok";

/** The standard event a lead or booking is on Meta and TikTok (the same names the browser pixels send). */
export const AD_EVENT: Record<AdKind, string> = { lead: "Lead", booking: "Schedule" };

/** The owner's server tokens, kept in Vault as business secrets (write-only). */
export const AD_TOKENS: Record<AdPlatform, { name: string; host: string; header: string; prefix: string }> = {
  meta: { name: "META_CONVERSIONS_TOKEN", host: "graph.facebook.com", header: "Authorization", prefix: "Bearer " },
  tiktok: { name: "TIKTOK_EVENTS_TOKEN", host: "business-api.tiktok.com", header: "Access-Token", prefix: "" },
};
export const META_API_VERSION = "v25.0";
export const metaEventsUrl = (pixel: string) => `https://graph.facebook.com/${META_API_VERSION}/${encodeURIComponent(pixel)}/events`;
export const TIKTOK_EVENTS_URL = "https://business-api.tiktok.com/open_api/v1.3/event/track/";

/** A lead's or booking's source, checked: every value is what its platform documents, or absent. */
export type AdSource = {
  eventId: string;
  pageUrl?: string;
  utm: Partial<Record<(typeof UTM_KEYS)[number], string>>;
  clicks: Partial<Record<ClickId, string>>;
  fbp?: string;
  fbc?: string;
  ttp?: string;
  /** When the visitor arrived from the ad (from their browser; within the last 90 days). */
  clickedAt?: string;
  consent: boolean;
};

const CLICK_RE = /^[A-Za-z0-9._~-]{1,500}$/;
const EVENT_ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const FBP_RE = /^fb\.\d\.\d{10,16}\.\d{1,30}$/;
const FBC_RE = /^fb\.\d\.\d{10,16}\.[A-Za-z0-9._~-]{1,500}$/;
const TTP_RE = /^[A-Za-z0-9._~-]{1,100}$/;
const DAY = 86_400_000;

const text = (v: unknown, max: number) =>
  String(v ?? "")
    // eslint-disable-next-line no-control-regex -- strip control characters from pasted tags
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, max);
const match = (v: unknown, re: RegExp) => {
  const s = String(v ?? "").trim();
  return re.test(s) ? s : undefined;
};

/** Only the page's address (no query or fragment, which can carry anything the visitor typed). */
export function cleanPageUrl(v: unknown): string | undefined {
  try {
    const u = new URL(String(v ?? ""));
    if (u.protocol !== "https:" && u.protocol !== "http:") return undefined;
    const s = `${u.origin}${u.pathname}`;
    return s.length <= 1000 ? s : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The tags the browser sent with a form (`get` reads one field), checked. `newId` makes an event id
 * when the browser sent none (an old page, or a browser without crypto).
 */
export function readVisit(get: (key: string) => unknown, now: number, newId: () => string): AdSource {
  const utm: AdSource["utm"] = {};
  for (const k of UTM_KEYS) {
    const v = text(get(k), 100);
    if (v) utm[k] = v;
  }
  const clicks: AdSource["clicks"] = {};
  for (const k of CLICK_IDS) {
    const v = match(get(k), CLICK_RE);
    if (v) clicks[k] = v;
  }
  const landed = Number(get("landed_at"));
  const clickedAt = Number.isFinite(landed) && landed > now - 90 * DAY && landed <= now + 60_000 ? new Date(Math.min(landed, now)).toISOString() : undefined;
  const src: AdSource = {
    eventId: match(get("event_id"), EVENT_ID_RE) ?? newId(),
    utm,
    clicks,
    consent: String(get("consent") ?? "") === "yes",
  };
  const pageUrl = cleanPageUrl(get("page_url"));
  if (pageUrl) src.pageUrl = pageUrl;
  const fbp = match(get("fbp"), FBP_RE);
  if (fbp) src.fbp = fbp;
  const fbc = match(get("fbc"), FBC_RE);
  if (fbc) src.fbc = fbc;
  const ttp = match(get("ttp"), TTP_RE);
  if (ttp) src.ttp = ttp;
  if (clickedAt) src.clickedAt = clickedAt;
  return src;
}

/** Worth keeping: it came from a tagged link or an ad, or an ad platform already knows the browser. */
export const hasAdSource = (s: AdSource) => Object.keys(s.utm).length > 0 || Object.keys(s.clicks).length > 0 || !!(s.fbp || s.fbc || s.ttp);

/** Meta's click id cookie value: the one the pixel set, else built from the ad click (fb.1.<ms>.<fbclid>). */
export function fbcFor(s: AdSource, now: number): string | undefined {
  if (s.fbc) return s.fbc;
  if (!s.clicks.fbclid) return undefined;
  const at = s.clickedAt ? Date.parse(s.clickedAt) : now;
  return `fb.1.${at}.${s.clicks.fbclid}`;
}

/** May this visitor's event go to the ad platforms at all? Only with their yes, or when the owner turned the question off. */
export const mayShare = (t: SiteTracking | undefined, s: AdSource) => !!t && (t.askConsent === false || s.consent);

export type SendPlan = Record<AdPlatform, { send: true } | { send: false; why: string }>;

/**
 * Which platforms get this event, and why not. Each needs its pixel id, the owner's server token,
 * the visitor's yes, and something the platform can match the visitor by (its click id or browser id).
 */
export function planSends(t: SiteTracking | undefined, s: AdSource, tokens: Partial<Record<AdPlatform, boolean>>, now: number): SendPlan {
  const share = mayShare(t, s);
  const one = (pixel: string | undefined, token: boolean | undefined, matchable: boolean) =>
    !pixel ? { send: false as const, why: "no pixel" } : !token ? { send: false as const, why: "no server token" } : !share ? { send: false as const, why: "no consent" } : !matchable ? { send: false as const, why: "nothing to match" } : { send: true as const };
  return {
    meta: one(t?.metaPixel, tokens.meta, !!(fbcFor(s, now) || s.fbp)),
    tiktok: one(t?.tiktokPixel, tokens.tiktok, !!(s.clicks.ttclid || s.ttp)),
  };
}

export type EventOptions = { eventTime: number; userAgent?: string; value?: { amount: number; currency: string } };

const valueOf = (o: EventOptions) => (o.value && o.value.amount > 0 && /^[A-Z]{3}$/.test(o.value.currency) ? { value: Math.round(o.value.amount * 100) / 100, currency: o.value.currency } : undefined);

/** One event for Meta's Conversions API (POST metaEventsUrl(pixel)). */
export function metaPayload(s: AdSource, kind: AdKind, o: EventOptions) {
  const fbc = fbcFor(s, o.eventTime * 1000);
  const value = valueOf(o);
  return {
    data: [
      {
        event_name: AD_EVENT[kind],
        event_time: o.eventTime,
        event_id: s.eventId,
        action_source: "website",
        ...(s.pageUrl ? { event_source_url: s.pageUrl } : {}),
        user_data: { ...(fbc ? { fbc } : {}), ...(s.fbp ? { fbp: s.fbp } : {}), ...(o.userAgent ? { client_user_agent: o.userAgent } : {}) },
        ...(value ? { custom_data: value } : {}),
      },
    ],
  };
}

/** One event for TikTok's Events API (POST TIKTOK_EVENTS_URL). */
export function tiktokPayload(pixel: string, s: AdSource, kind: AdKind, o: EventOptions) {
  const value = valueOf(o);
  return {
    event_source: "web",
    event_source_id: pixel,
    data: [
      {
        event: AD_EVENT[kind],
        event_time: o.eventTime,
        event_id: s.eventId,
        user: { ...(s.clicks.ttclid ? { ttclid: s.clicks.ttclid } : {}), ...(s.ttp ? { ttp: s.ttp } : {}), ...(o.userAgent ? { user_agent: o.userAgent } : {}) },
        ...(s.pageUrl ? { page: { url: s.pageUrl } } : {}),
        ...(value ? { properties: value } : {}),
      },
    ],
  };
}

/** The saved row (public.ad_sources) back into a source, for an event sent later (a deposit paid on Stripe). */
export function sourceFromRow(r: Record<string, unknown>): AdSource {
  const s: AdSource = { eventId: String(r.event_id), utm: {}, clicks: {}, consent: r.consent === true };
  for (const k of UTM_KEYS) if (typeof r[k] === "string" && r[k]) s.utm[k] = r[k] as string;
  for (const k of CLICK_IDS) if (typeof r[k] === "string" && r[k]) s.clicks[k] = r[k] as string;
  if (typeof r.page_url === "string" && r.page_url) s.pageUrl = r.page_url;
  if (typeof r.fbp === "string" && r.fbp) s.fbp = r.fbp;
  if (typeof r.fbc === "string" && r.fbc) s.fbc = r.fbc;
  if (typeof r.ttp === "string" && r.ttp) s.ttp = r.ttp;
  if (typeof r.clicked_at === "string" && r.clicked_at) s.clickedAt = new Date(r.clicked_at).toISOString();
  return s;
}

/**
 * The row to save for a lead or booking record. Pass the user agent only when the event may be
 * shared (mayShare): it's kept for an event sent later, when a deposit is paid on Stripe.
 */
export function sourceRow(s: AdSource, at: { tableId: string; recordId: string; kind: AdKind; pageId?: string }, userAgent: string | undefined) {
  return {
    table_id: at.tableId,
    record_id: at.recordId,
    kind: at.kind,
    event_id: s.eventId,
    page_id: at.pageId ?? null,
    page_url: s.pageUrl ?? null,
    ...Object.fromEntries(UTM_KEYS.map((k) => [k, s.utm[k] ?? null])),
    ...Object.fromEntries(CLICK_IDS.map((k) => [k, s.clicks[k] ?? null])),
    fbp: s.fbp ?? null,
    fbc: s.fbc ?? null,
    ttp: s.ttp ?? null,
    clicked_at: s.clickedAt ?? null,
    consent: s.consent,
    user_agent: userAgent ? userAgent.slice(0, 500) : null,
  };
}
