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
/**
 * The route a site's own path is served from. A website's sitemap lives at /s/<slug>/site-map.xml:
 * Next.js treats any folder named sitemap.xml as its own sitemap file, which under /s/[slug] never
 * matches, so <site>/sitemap.xml and /s/<slug>/sitemap.xml are rewritten there.
 */
export function siteRoute(pathname: string): string {
  return pathname.replace(/^(\/s\/[^/]+)\/sitemap\.xml$/, "$1/site-map.xml");
}

export function sitePath(kind: "home" | "landing", slug: string, path: string, homeUrl: string, opts: { landingHome?: string | null; root?: boolean } = {}): { rewrite: string } | { redirect: string } {
  const front = path === "/" || path === "";
  if (kind === "landing" && front) {
    if (opts.landingHome) return { rewrite: `/s/${slug}/${opts.landingHome}` };
    if (opts.root) return { redirect: homeUrl };
  }
  return { rewrite: front ? `/s/${slug}` : siteRoute(`/s/${slug}${path}`) };
}

/** At most this many old landing addresses keep forwarding. */
export const MAX_FORWARDS = 10;

/**
 * Old landing addresses that keep working after the landing address changes: every landing host
 * the domain had before (and still-forwarded ones), minus the hosts it uses now. Newest first.
 * Website hosts aren't kept: when the main website moves off, its DNS points elsewhere.
 */
export function forwardedHosts(before: Pick<SiteDomain, "domain" | "landing" | "root"> | null, next: Pick<SiteDomain, "domain" | "landing" | "root">, previous: string[] = []): string[] {
  const now = new Set(domainHosts(next).map((h) => h.host));
  const dropped = before ? domainHosts(before).filter((h) => h.kind === "landing").map((h) => h.host) : [];
  return [...new Set([...dropped, ...previous])].filter((h) => !now.has(h)).slice(0, MAX_FORWARDS);
}

/** Where a visit to an old landing address goes: the same page on the current one. */
export function forwardUrl(to: string, path: string, search = ""): string {
  return `https://${to}${path.startsWith("/") ? path : `/${path}`}${search}`;
}

/**
 * The app's own addresses: local dev, IPs, Vercel previews, and anything on the app's or the shared
 * site domain's registered domain (app.example.com, www.example.com, sites.example.com…). Every
 * other host is an owner's domain, which only ever shows a business's site (or "not found").
 */
export function isAppAddress(host: string, env: { appUrl?: string; siteDomain?: string }): boolean {
  if (!host || host === "localhost" || /^[0-9.]+$/.test(host) || host.endsWith(".vercel.app") || host.endsWith(".localhost")) return true;
  let app = "";
  try {
    app = new URL(env.appUrl ?? "").hostname.toLowerCase();
  } catch {}
  const own = [app, env.siteDomain?.toLowerCase() ?? ""].filter(Boolean).map((h) => guessApex(h));
  const apex = guessApex(host);
  return own.includes(apex);
}

/**
 * Tailor Waves' own pages (the app, tailorwaves.com, previews), not a business's site: an app address
 * that isn't <slug>.<SITE_DOMAIN>. Decides who gets Tailor Waves' /favicon.ico.
 */
export function isOwnAddress(host: string, env: { appUrl?: string; siteDomain?: string }): boolean {
  const site = env.siteDomain?.toLowerCase();
  if (site && host.endsWith(`.${site}`) && host !== `www.${site}`) return false;
  return isAppAddress(host, env);
}

/** A connected domain as the Website › Domain screen sees it (fresh from the hosting). */
export interface DomainSnapshot extends SiteDomain {
  hosts: { host: string; kind: "home" | "landing"; ok: boolean; records: { type: string; name: string; value: string }[] }[];
  forwards: { host: string; ok: boolean }[];
  /** False when the hosting can't add addresses by itself (support switches them on). */
  automatic: boolean;
  /** The landing page the bare landing address opens (its id), if chosen. */
  front: string | null;
}

/**
 * The domain setup in plain words for the owner's assistant: what each address does now, what's
 * missing, and what to do about it — so it diagnoses from facts, never guesses DNS.
 */
export function explainDomain(d: DomainSnapshot | null, pages: { id: string; slug: string; title: string }[]): { summary: string; addresses: { address: string; does: string; working: boolean; add_records?: { type: string; name: string; value: string }[] }[]; problems: string[]; landing_links: Record<string, string> } {
  if (!d) return { summary: "No domain connected: the website and landing pages are on Tailor Waves' address (Website › Domain connects one).", addresses: [], problems: [], landing_links: {} };
  const land = landingHost(d);
  const frontPage = pages.find((p) => p.id === d.front) ?? (pages.length === 1 ? pages[0] : undefined);
  const front = frontPage ? `opens the landing page "${frontPage.title}" (/${frontPage.slug})` : d.root ? "opens the main website" : "opens the website's home page (no front page chosen)";
  const addresses = [
    ...d.hosts.map((h) => ({
      address: h.host,
      does: h.kind === "home" ? (h.host === land ? `main website; landing pages at ${land}/<page>` : "main website") : `landing pages at ${h.host}/<page>; the bare address ${front}`,
      working: h.ok,
      ...(h.ok ? {} : { add_records: h.records }),
    })),
    ...d.forwards.map((f) => ({ address: f.host, does: d.verified ? `old landing address: forwards each visit to the same page on ${land}` : `old landing address: shows the landing pages until ${land} works, then forwards there`, working: f.ok })),
  ];
  const problems: string[] = [];
  const missing = d.hosts.filter((h) => !h.ok);
  if (missing.length) problems.push(`Not working yet: ${missing.map((h) => h.host).join(", ")}. The owner adds the records listed for it at their domain provider (exactly as shown on Website › Domain); DNS can take up to an hour. Until then links use the old address.`);
  if (!d.automatic) problems.push(`These addresses must also be switched on at Tailor Waves' hosting by support: ${d.hosts.map((h) => h.host).join(", ")}.`);
  if (!d.root && !d.landing && guessApex(d.domain) === d.domain) problems.push(`Landing pages are set on ${d.domain} itself while the main website lives elsewhere: that would move their main website. Fix: put "go" in "Landing pages on" and Save.`);
  if (pages.length > 1 && !frontPage) problems.push(`The bare address ${land} shows the website home, not a landing page. If an ad links there, pick "Front page of the landing address" on Website › Domain.`);
  const broken = d.forwards.filter((f) => !f.ok);
  if (broken.length) problems.push(`Old address${broken.length > 1 ? "es" : ""} ${broken.map((f) => f.host).join(", ")} no longer point here, so old links to them fail. The owner restores the record at their domain provider, or removes the address on Website › Domain.`);
  const summary = `${d.domain}: ${d.verified ? "live" : "waiting for DNS"}. Landing pages at ${land}/<page>${d.root ? `; main website on ${d.domain}` : "; main website lives elsewhere (untouched)"}.`;
  return { summary, addresses, problems, landing_links: Object.fromEntries(pages.map((p) => [p.slug, `https://${land}/${p.slug}`])) };
}
