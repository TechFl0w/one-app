import { frontDoorHosts } from "./frontDoor";
import { guessApex } from "./siteAddress";

/**
 * Google Analytics for Tailor Waves itself: the landing page (tailorwaves.com), sign-in and
 * onboarding, the legal pages and the app. Pure rules; the browser side is
 * components/analytics/PlatformAnalytics.tsx. Never on a business's own pages (its website,
 * booking page, customer links): those belong to the business, which adds its own Google tag in
 * Settings › Website › Ads & tracking (engine/tracking.ts).
 */

/** The measurement id (NEXT_PUBLIC_GA_MEASUREMENT_ID, one per environment), or undefined when unset or not a GA4 id. */
export function gaMeasurementId(raw: string | undefined): string | undefined {
  const id = (raw ?? "").trim().toUpperCase();
  return /^G-[A-Z0-9]{4,20}$/.test(id) ? id : undefined;
}

/** Our own addresses: the app's host and the front door (tailorwaves.com). Local only when no app address is set. */
export function isPlatformHost(host: string, appUrl?: string): boolean {
  const h = host.toLowerCase().split(":")[0];
  let app = "";
  try {
    app = new URL(appUrl ?? "").hostname.toLowerCase();
  } catch {
    return h === "localhost" || h === "127.0.0.1";
  }
  return h === app || frontDoorHosts(appUrl).includes(h);
}

/**
 * Paths on our own hosts that belong to a business or its customers, or are only ever framed:
 * websites and previews, booking pages, customer portals, documents and payment returns, staff
 * text sign-ups, our own control center, and APIs.
 */
const NOT_OURS = ["/s", "/book", "/c", "/d", "/texts", "/paid", "/site-preview", "/start/preview", "/control", "/api"];

export const tracksPath = (path: string): boolean => !NOT_OURS.some((p) => path === p || path.startsWith(`${p}/`));

/** Where the consent banner stays out of the way: the full-screen demo (its page views are still counted without cookies). */
export const asksConsentOn = (path: string): boolean => tracksPath(path) && path !== "/demo" && !path.startsWith("/demo/");

/** A path segment that is an id or a secret (record and business ids, invite tokens), not a word. */
const isId = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) || (s.length >= 16 && /\d/.test(s) && /^[A-Za-z0-9_-]+$/.test(s));

/**
 * The path as Google sees it: ids and tokens become placeholders, so no business, record or
 * invite is identifiable and the same screen counts as one page (/b/[business]/p/customers).
 */
export function analyticsPath(path: string): string {
  const parts = path.split("/");
  const out = parts.map((seg, i) => {
    if (!seg) return seg;
    const prev = parts[i - 1];
    if (prev === "b" && i === 2) return "[business]";
    if (prev === "invite" && i === 2) return "[token]";
    return isId(seg) ? "[id]" : seg;
  });
  return out.join("/") || "/";
}

/** Query parameters Google reads for where a visit came from; everything else (searches, drafts, tokens) stays out. */
const CAMPAIGN = /^(utm_[a-z_]+|gclid|gbraid|wbraid|dclid|fbclid|msclkid|ttclid)$/;

/** The page address sent to Google: our origin, the placeholder path and only the campaign parameters. */
export function analyticsLocation(origin: string, path: string, search: string): string {
  const keep = new URLSearchParams();
  for (const [k, v] of new URLSearchParams(search)) if (CAMPAIGN.test(k)) keep.append(k, v.slice(0, 200));
  const q = keep.toString();
  return `${origin}${analyticsPath(path)}${q ? `?${q}` : ""}`;
}

/** Page titles inside the app can name a customer or record, so only public pages send theirs. */
export const analyticsTitle = (path: string, title: string): string => (path === "/b" || path.startsWith("/b/") ? "Tailor Waves app" : title.slice(0, 100));

/**
 * The cookie domain for the visitor's choice, shared by tailorwaves.com and app.tailorwaves.com so
 * they're asked once. Undefined (this host only) locally or on a host that isn't a subdomain of ours.
 */
export function consentCookieDomain(host: string, appUrl?: string): string | undefined {
  const h = host.toLowerCase().split(":")[0];
  const [apex] = frontDoorHosts(appUrl);
  // Shared hosting addresses (a staging deploy on vercel.app) take no domain-wide cookies.
  if (!apex || SHARED_HOSTING.has(apex)) return undefined;
  return h === apex || h.endsWith(`.${apex}`) ? guessApex(apex) : undefined;
}

const SHARED_HOSTING = new Set(["vercel.app", "netlify.app", "pages.dev", "herokuapp.com", "onrender.com", "fly.dev"]);

export const CONSENT_COOKIE = "tw_analytics";
export type Consent = "yes" | "no";

/** The visitor's choice from the cookie header (document.cookie), or null before they choose. */
export function readConsent(cookies: string): Consent | null {
  const m = cookies.match(new RegExp(`(?:^|;\\s*)${CONSENT_COOKIE}=(yes|no)(?:;|$)`));
  return (m?.[1] as Consent | undefined) ?? null;
}

/** The cookie that keeps the choice for a year. */
export function consentCookie(choice: Consent, domain?: string, secure = true): string {
  return `${CONSENT_COOKIE}=${choice}; Path=/; Max-Age=${365 * 86_400}; SameSite=Lax${domain ? `; Domain=${domain}` : ""}${secure ? "; Secure" : ""}`;
}

/** Google's consent settings: analytics cookies only after a yes; advertising never (we don't advertise from these pages). */
export const consentState = (choice: Consent | null) => ({
  analytics_storage: choice === "yes" ? "granted" : "denied",
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
});
