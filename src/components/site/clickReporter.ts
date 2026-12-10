import { classifyClick, cleanEventName, type ClickKind } from "@/engine/siteClicks";

/**
 * Counts what visitors click on the public website (the page sets where clicks go with
 * startClickReporting). Once per visitor session per button; sent with sendBeacon so a click
 * that leaves the page (a booking site, a phone call) is still counted.
 */
let target: { slug: string; pageId: string } | null = null;

export function startClickReporting(slug: string, pageId: string): () => void {
  const t = { slug, pageId };
  target = t;
  return () => {
    if (target === t) target = null;
  };
}

export function reportClick(kind: ClickKind, label: string): void {
  const t = target;
  if (!t || !label) return;
  const key = `one-click:${t.pageId}:${kind}:${label}`;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
  } catch {
    // Private mode without storage: count anyway.
  }
  const body = JSON.stringify({ slug: t.slug, page: t.pageId, kind, label });
  try {
    if (navigator.sendBeacon?.("/api/site/click", new Blob([body], { type: "application/json" }))) return;
  } catch {}
  void fetch("/api/site/click", { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true }).catch(() => {});
}

/** A click on a link (`href` as written, `text` what the visitor saw). */
export function reportLink(href: string, text?: string | null): void {
  const c = classifyClick(href, text);
  if (c) reportClick(c.kind, c.label);
}

/** A page's own moment ("Quiz started"). */
export function reportEvent(name: unknown): void {
  const n = cleanEventName(name);
  if (n) reportClick("event", n);
}
