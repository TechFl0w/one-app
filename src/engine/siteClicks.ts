/**
 * What visitors do on the website and landing pages: every link and button click is sorted into a
 * kind (booking, call, email…) and kept with its text ("Book with Jane"), and pages can report
 * their own moments (trackEvent("Quiz started")). Pure: the browser and the server both use it.
 */

export const CLICK_KINDS = ["book", "call", "email", "text", "directions", "social", "outbound", "section", "event"] as const;
export type ClickKind = (typeof CLICK_KINDS)[number];

/** Plain names for owners (plural, as column and badge labels). */
export const CLICK_KIND_LABEL: Record<ClickKind, string> = {
  book: "Booking",
  call: "Calls",
  email: "Emails",
  text: "Texts",
  directions: "Directions",
  social: "Social",
  outbound: "Other links",
  section: "On-page",
  event: "Events",
};

// Online booking tools a business may link to instead of Tailor Waves' booking page.
export const BOOKING_HOSTS = /(^|\.)(janeapp\.com|calendly\.com|acuityscheduling\.com|as\.me|squareup\.com|square\.site|setmore\.com|simplybook\.(me|it)|fresha\.com|vagaro\.com|mindbodyonline\.com|booksy\.com|zocdoc\.com|schedulicity\.com|clinicsense\.com|cliniko\.com|noterro\.com|opentable\.(com|ca)|resy\.com|tock\.com|book\.housecallpro\.com|youcanbook\.me|tidycal\.com|zcal\.co|cal\.com)$/i;
const MAP_HOSTS = /(^|\.)(maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl|maps\.apple\.com|waze\.com)$/i;
const SOCIAL_HOSTS = /(^|\.)(instagram\.com|facebook\.com|fb\.com|tiktok\.com|youtube\.com|youtu\.be|x\.com|twitter\.com|linkedin\.com|pinterest\.[a-z.]+|threads\.net)$/i;
const BOOK_WORDS = /\b(book|booking|appointment|schedule|reserve|reservation)\b/i;

/** Text as owners will read it: one line, at most 80 characters. */
export function cleanLabel(text: string | null | undefined): string {
  return String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
}

/**
 * The kind and label of a click on a link. `href` as written ("#book", "tel:…", "https://…",
 * "#quiz"); `text` is what the visitor saw on it. Null for clicks that mean nothing (an empty "#").
 */
export function classifyClick(href: string, text?: string | null): { kind: ClickKind; label: string } | null {
  const h = String(href ?? "").trim();
  const t = cleanLabel(text);
  if (!h || h === "#") return null;
  if (h === "#book") return { kind: "book", label: t || "Book" };
  if (h.startsWith("#")) return { kind: "section", label: t || h.slice(0, 80) };
  if (/^tel:/i.test(h)) return { kind: "call", label: t || h.slice(4, 84) };
  if (/^sms:/i.test(h)) return { kind: "text", label: t || h.slice(4, 84) };
  if (/^mailto:/i.test(h)) return { kind: "email", label: t || h.slice(7, 87).split("?")[0] };
  let url: URL;
  try {
    url = new URL(h, "https://site.invalid");
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  const host = url.hostname.toLowerCase();
  const fallback = host === "site.invalid" ? url.pathname.slice(0, 80) : host.replace(/^www\./, "");
  if (url.pathname.startsWith("/book/") || BOOKING_HOSTS.test(host)) return { kind: "book", label: t || fallback };
  if (MAP_HOSTS.test(host) || (/(^|\.)google\.[a-z.]+$/.test(host) && url.pathname.startsWith("/maps"))) return { kind: "directions", label: t || "Directions" };
  if (SOCIAL_HOSTS.test(host)) return { kind: "social", label: t || fallback };
  if (BOOK_WORDS.test(t)) return { kind: "book", label: t };
  return { kind: "outbound", label: t || fallback };
}

/** A page's own event name ("Quiz started"), or null when it can't be one. */
export function cleanEventName(name: unknown): string | null {
  const n = cleanLabel(typeof name === "string" ? name : "").slice(0, 60);
  return n ? n : null;
}

/** Counts per page: kind → total, and the labels inside each kind (most first). */
export type PageClicks = Record<string, { total: number; byKind: Partial<Record<ClickKind, number>>; items: { kind: ClickKind; label: string; count: number }[] }>;

export function groupClicks(rows: { page_id: string; kind: string; label: string; count: number }[]): PageClicks {
  const out: PageClicks = {};
  const items = new Map<string, { page: string; kind: ClickKind; label: string; count: number }>();
  for (const r of rows) {
    if (!(CLICK_KINDS as readonly string[]).includes(r.kind)) continue;
    const kind = r.kind as ClickKind;
    const p = (out[r.page_id] ??= { total: 0, byKind: {}, items: [] });
    p.total += r.count;
    p.byKind[kind] = (p.byKind[kind] ?? 0) + r.count;
    const key = `${r.page_id}\u0000${kind}\u0000${r.label}`;
    const it = items.get(key) ?? { page: r.page_id, kind, label: r.label, count: 0 };
    it.count += r.count;
    items.set(key, it);
  }
  for (const it of items.values()) out[it.page].items.push({ kind: it.kind, label: it.label, count: it.count });
  for (const p of Object.values(out)) p.items.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return out;
}
