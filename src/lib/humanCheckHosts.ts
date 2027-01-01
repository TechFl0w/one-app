/**
 * Which addresses Cloudflare Turnstile (the "sent by a person" check on public forms) runs on.
 * A Turnstile widget only works on the hostnames listed for it in Cloudflare, so the check runs
 * where the widget is known to work: the app's own address, every <slug>.<SITE_DOMAIN> website,
 * and any extra hostnames in TURNSTILE_HOSTNAMES (owners' own domains, once added to the widget).
 * On other addresses the form skips the check and relies on the hidden trap field and rate limits,
 * rather than failing for every visitor. Cloudflare's test keys work on any address.
 * Pure, so the server and the tests share it.
 */

/** Cloudflare's published test site keys and secrets start like this (1x always passes, 2x always fails, 3x forces a challenge). */
export const isTurnstileTestKey = (key: string | undefined) => !!key && /^[123]x0{8,}/.test(key.trim());

const clean = (h: string) =>
  h
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[/:].*$/, "")
    .replace(/^\*\./, "")
    .replace(/\.$/, "");

/** The hostnames the widget covers (each also covers its subdomains, as in Cloudflare). */
export function turnstileHostnames(env: { appUrl?: string; siteDomain?: string; extra?: string }): string[] {
  const out = [env.appUrl, env.siteDomain, ...(env.extra ?? "").split(/[\s,]+/)].filter((h): h is string => !!h && !!h.trim()).map(clean).filter(Boolean);
  return [...new Set(out)];
}

/** True when the widget can run on this page's address. */
export function turnstileCoversHost(host: string | null | undefined, env: { siteKey?: string; appUrl?: string; siteDomain?: string; extra?: string }): boolean {
  if (!env.siteKey) return false;
  if (isTurnstileTestKey(env.siteKey)) return true;
  const h = clean(host ?? "");
  if (!h) return false;
  return turnstileHostnames(env).some((d) => h === d || h.endsWith(`.${d}`));
}
