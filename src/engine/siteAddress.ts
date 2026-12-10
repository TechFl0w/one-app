/**
 * Where a business's website and landing pages live:
 * - on the owner's own domain once it's connected and working: the website at example.com (and
 *   www.example.com), landing pages on one subdomain, go.example.com/<page> — or on the domain
 *   itself (landing ""), e.g. offers.example.com/<page> when the main site lives elsewhere;
 * - else on Tailor Waves' site domain (SITE_DOMAIN): <slug>.tailorwaves.site and <slug>.tailorwaves.site/<page>;
 * - else on the app itself: <app>/s/<slug> and <app>/s/<slug>/<page>.
 * Pure: the server passes in the environment and the business's domain settings.
 */

export interface SiteDomain {
  /** The owner's domain, without www: "vanchiro.com" (or a subdomain of it: "headaches.vanchiro.com"). */
  domain: string;
  /** The landing pages' subdomain label: "go" → go.vanchiro.com; "" → on the domain itself. */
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

/**
 * Subdomains of the site domain no business gets (www.tailorwaves.site, login.tailorwaves.site…):
 * they'd look official or be taken for the platform's own. New booking slugs skip them; the proxy
 * serves none of them as a site.
 */
export const RESERVED_SITE_SLUGS = new Set([
  "www", "app", "api", "admin", "mail", "email", "smtp", "imap", "login", "signin", "sign-in", "signup", "sign-up", "account",
  "accounts", "auth", "oauth", "clerk", "support", "help", "status", "security", "billing", "pay", "payment", "payments", "checkout",
  "docs", "blog", "dashboard", "staging", "dev", "test", "demo", "tailorwaves", "tailor-waves", "official", "verify", "secure",
]);
export const isReservedSiteSlug = (slug: string) => RESERVED_SITE_SLUGS.has(slug.toLowerCase());

export function siteUrls(slug: string, env: SiteEnv, custom?: SiteDomain | null): SiteUrls {
  const shared = env.siteDomain ? `https://${slug}.${env.siteDomain}` : `${trim(env.appUrl)}/s/${slug}`;
  if (custom?.verified) {
    const home = custom.root ? `https://${custom.domain}` : shared;
    return { home, landing: (p) => `https://${landingHost(custom)}/${p}` };
  }
  return { home: shared, landing: (p) => `${shared}/${p}` };
}

/** Where landing pages are served: go.example.com, or the domain itself. */
export const landingHost = (d: Pick<SiteDomain, "domain" | "landing">) => (d.landing ? `${d.landing}.${d.domain}` : d.domain);

/**
 * The hosts a connected domain needs: the website's (unless off; www only for a top-level domain)
 * and the landing pages' (none extra when they share the website's host).
 */
export function domainHosts(d: Pick<SiteDomain, "domain" | "landing" | "root">): { host: string; kind: "home" | "landing" }[] {
  const home = d.root ? [{ host: d.domain, kind: "home" as const }, ...(guessApex(d.domain) === d.domain ? [{ host: `www.${d.domain}`, kind: "home" as const }] : [])] : [];
  if (d.root && !d.landing) return home;
  return [...home, { host: landingHost(d), kind: "landing" as const }];
}

// Two-part endings people register under (vanchiro.co.uk): the domain is the three last labels.
const SECOND_LEVEL = /\.(co|com|org|net|ac|gov|ltd|plc|me|edu)\.[a-z]{2}$/;

/** The registered domain a host belongs to (where its DNS is managed): "go.headaches.vanchiro.com" → "vanchiro.com". */
export function guessApex(host: string): string {
  const parts = host.split(".");
  const n = SECOND_LEVEL.test(host) ? 3 : 2;
  return parts.slice(-n).join(".");
}

/**
 * The DNS record a host needs at the owner's domain provider: the registered domain itself gets an
 * A record on "@"; anything under it a CNAME named for its part before the domain ("go.headaches").
 */
export function pointingRecord(host: string, apex: string = guessApex(host), target = { ip: "76.76.21.21", cname: "cname.vercel-dns.com" }): { type: string; name: string; value: string } {
  if (host === apex) return { type: "A", name: "@", value: target.ip };
  return { type: "CNAME", name: recordName(host, apex), value: target.cname };
}

/** A record's name as DNS providers want it: relative to the registered domain ("@" for itself). */
export function recordName(host: string, apex: string): string {
  if (host === apex) return "@";
  return host.endsWith(`.${apex}`) ? host.slice(0, -apex.length - 1) : host;
}

/**
 * Proof that the business controls the domain: a TXT record `_one-verify.<domain>` holding its
 * token. Hosting (Vercel) only checks which *account* owns a domain, and every business shares
 * Tailor Waves', so without this the first business to type a domain would get its traffic.
 */
export const ownershipHost = (domain: string) => `_one-verify.${domain}`;
export const ownershipValue = (token: string) => `one-verify=${token}`;

export function ownershipRecord(domain: string, token: string, apex: string = guessApex(domain)): { type: string; name: string; value: string } {
  return { type: "TXT", name: recordName(ownershipHost(domain), apex), value: ownershipValue(token) };
}

/** Whether TXT answers (as `dns.resolveTxt` returns them: chunks per record) hold the token. */
export function hasOwnershipToken(txt: string[][], token: string): boolean {
  if (!/^[a-f0-9]{32}$/.test(token)) return false;
  return txt.some((chunks) => chunks.join("").trim() === ownershipValue(token));
}

const LABEL = /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/;
const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** "https://www.VanChiro.com/" → "vanchiro.com"; null when it isn't a domain. */
export function cleanSiteDomain(input: string): string | null {
  const d = input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
  return DOMAIN.test(d) && d.length <= 200 ? d : null;
}

/** "Go", " offers " → "go", "offers"; "" (on the domain itself); null when it can't be a subdomain label. */
export function cleanLandingLabel(input: string): string | null {
  const l = input.trim().toLowerCase();
  if (!l) return "";
  return LABEL.test(l) && l !== "www" ? l : null;
}

/**
 * Where a request to a site host goes inside the app (proxy rewrites). `kind` comes from the
 * host lookup: "home" serves the website, "landing" serves landing pages. A landing host's own
 * front page shows its only landing page (`landingHome`); with several, the main website when it's
 * on the owner's domain, else the website right there (visitors never land on a Tailor Waves address).
 */
export function sitePath(kind: "home" | "landing", slug: string, path: string, homeUrl: string, opts: { landingHome?: string | null; root?: boolean } = {}): { rewrite: string } | { redirect: string } {
  const front = path === "/" || path === "";
  if (kind === "landing" && front) {
    if (opts.landingHome) return { rewrite: `/s/${slug}/${opts.landingHome}` };
    if (opts.root) return { redirect: homeUrl };
  }
  return { rewrite: front ? `/s/${slug}` : `/s/${slug}${path}` };
}
