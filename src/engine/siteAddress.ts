/**
 * Where a business's website and landing pages live:
 * - on the owner's own domain once it's connected and working: the website at example.com (and
 *   www.example.com), landing pages on one subdomain, go.example.com/<page>;
 * - else on One App's site domain (SITE_DOMAIN): <slug>.oneapp.site and <slug>.oneapp.site/<page>;
 * - else on the app itself: <app>/s/<slug> and <app>/s/<slug>/<page>.
 * Pure: the server passes in the environment and the business's domain settings.
 */

export interface SiteDomain {
  /** The owner's domain, without www: "vanchiro.com". */
  domain: string;
  /** The landing pages' subdomain label: "go" → go.vanchiro.com. */
  landing: string;
  /** Also serve the main website on the domain itself (off when their site lives elsewhere). */
  root: boolean;
  /** Only a verified, working domain is used in links. */
  verified: boolean;
}

export interface SiteEnv {
  appUrl: string;
  siteDomain?: string;
}

export interface SiteUrls {
  /** The main website. */
  home: string;
  /** A landing page's address. */
  landing: (pageSlug: string) => string;
}

const trim = (u: string) => u.replace(/\/$/, "");

export function siteUrls(slug: string, env: SiteEnv, custom?: SiteDomain | null): SiteUrls {
  const shared = env.siteDomain ? `https://${slug}.${env.siteDomain}` : `${trim(env.appUrl)}/s/${slug}`;
  if (custom?.verified) {
    const home = custom.root ? `https://${custom.domain}` : shared;
    return { home, landing: (p) => `https://${custom.landing}.${custom.domain}/${p}` };
  }
  return { home: shared, landing: (p) => `${shared}/${p}` };
}

/** The hosts a connected domain needs: the website's (unless off) and the landing pages'. */
export function domainHosts(d: Pick<SiteDomain, "domain" | "landing" | "root">): { host: string; kind: "home" | "landing" }[] {
  return [...(d.root ? [{ host: d.domain, kind: "home" as const }, { host: `www.${d.domain}`, kind: "home" as const }] : []), { host: `${d.landing}.${d.domain}`, kind: "landing" as const }];
}

const LABEL = /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/;
const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** "https://www.VanChiro.com/" → "vanchiro.com"; null when it isn't a domain. */
export function cleanSiteDomain(input: string): string | null {
  const d = input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
  return DOMAIN.test(d) && d.length <= 200 ? d : null;
}

/** "Go", " offers " → "go", "offers"; null when it can't be a subdomain label. */
export function cleanLandingLabel(input: string): string | null {
  const l = input.trim().toLowerCase();
  return LABEL.test(l) && l !== "www" ? l : null;
}

/**
 * Where a request to a site host goes inside the app (proxy rewrites). `kind` comes from the
 * host lookup: "home" serves the website, "landing" serves landing pages (its "/" goes to the website).
 */
export function sitePath(kind: "home" | "landing", slug: string, path: string, homeUrl: string): { rewrite: string } | { redirect: string } {
  if (kind === "landing" && (path === "/" || path === "")) return { redirect: homeUrl };
  return { rewrite: path === "/" || path === "" ? `/s/${slug}` : `/s/${slug}${path}` };
}
