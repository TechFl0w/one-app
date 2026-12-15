import { CLICK_IDS, UTM_KEYS } from "@/engine/adEvents";

const LANDING = "one-landing";
const CONSENT = "one-tracking-consent";
type Tags = Partial<Record<(typeof UTM_KEYS)[number] | (typeof CLICK_IDS)[number], string>>;

function fromUrl(): Tags {
  const q = new URLSearchParams(window.location.search);
  const out: Tags = {};
  for (const k of [...UTM_KEYS, ...CLICK_IDS]) {
    const v = (q.get(k) ?? "").slice(0, k.startsWith("utm_") ? 100 : 500);
    if (v) out[k] = v;
  }
  return out;
}

/**
 * The ad or post a visitor came from, kept for this browser tab so it still counts when they book
 * on another page (/book after a landing page). A new tagged link replaces it. Called by
 * SiteTracking when the page loads.
 */
export function rememberLanding() {
  if (typeof window === "undefined") return;
  const tags = fromUrl();
  if (!Object.keys(tags).length) return;
  try {
    sessionStorage.setItem(LANDING, JSON.stringify({ tags, at: Date.now() }));
  } catch {
    // No storage: the tags only count on this page.
  }
}

function landing(): { tags: Tags; at?: number } {
  const here = fromUrl();
  if (Object.keys(here).length) return { tags: here, at: Date.now() };
  try {
    const kept = JSON.parse(sessionStorage.getItem(LANDING) ?? "null") as { tags?: Tags; at?: number } | null;
    if (kept?.tags && typeof kept.tags === "object") return { tags: kept.tags, at: kept.at };
  } catch {
    // Nothing kept.
  }
  return { tags: {} };
}

const cookie = (name: string) => document.cookie.split("; ").find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) ?? "";
const newEventId = () => {
  try {
    return crypto.randomUUID();
  } catch {
    return "";
  }
};
let lastEventId = "";

/**
 * What a lead or booking sends with it, so the business sees which ad or post brought it: the
 * campaign tags and ad click ids from the link, the page, and a new event id that the browser
 * pixels and the server both use (so Meta and TikTok count the event once). The ad platforms' own
 * browser ids (_fbp, _fbc, _ttp) and the visitor's cookie choice go along; the server shares
 * nothing with the platforms without that yes (engine/adEvents.ts).
 */
export function visitTags(): Record<string, string> {
  if (typeof window === "undefined") return {};
  const { tags, at } = landing();
  lastEventId = newEventId();
  let consent = "";
  try {
    consent = localStorage.getItem(CONSENT) ?? "";
  } catch {
    // No storage: no recorded yes.
  }
  const out: Record<string, string> = { ...tags, event_id: lastEventId, page_url: window.location.href.split(/[?#]/)[0], consent };
  if (at && Object.keys(tags).length) out.landed_at = String(at);
  for (const [k, c] of [
    ["fbp", "_fbp"],
    ["fbc", "_fbc"],
    ["ttp", "_ttp"],
  ] as const) {
    const v = cookie(c);
    if (v) out[k] = decodeURIComponent(v).slice(0, 600);
  }
  return out;
}

/** visitTags under its first name, for the contact forms that send it field by field. */
export const utmFromLocation = visitTags;

/**
 * Tells the page's ad tags (SiteTracking) that a lead or booking happened, with the event id the
 * form sent (the last one visitTags made, unless given). Nothing about the visitor goes with it.
 */
export function track(event: "lead" | "booking", eventId?: string) {
  if (typeof window === "undefined") return;
  const id = eventId ?? lastEventId;
  if (!eventId) lastEventId = "";
  window.dispatchEvent(new CustomEvent("one:track", { detail: { event, eventId: id || undefined } }));
}
