import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanLandingLabel, cleanSiteDomain, domainHosts, forwardedHosts, guessApex, pointingRecord, recordName, siteUrls, type SiteDomain, type SiteUrls } from "@/engine/siteAddress";

/**
 * The owner's own domain for the website and landing pages. Each host (example.com, www, go.)
 * is added to this app's Vercel project, which issues its certificate; the owner adds the DNS
 * records shown. Links switch to the domain only once Vercel says every host works, so nothing
 * shared before then breaks.
 *
 * Server env: VERCEL_API_TOKEN, VERCEL_PROJECT_ID, VERCEL_TEAM_ID (optional). Without them the
 * domain is saved and its records shown, and someone adds the hosts in Vercel by hand.
 */

export interface HostState {
  host: string;
  kind: "home" | "landing";
  /** DNS points here and the host is verified on the project. */
  ok: boolean;
  /** Records to add at the domain provider. */
  records: { type: string; name: string; value: string }[];
}

export interface SiteDomainState extends SiteDomain {
  hosts: HostState[];
  /** False when this server can't add domains itself (no Vercel token). */
  automatic: boolean;
  /** The landing page the landing address's front page opens (its id); null: the only one, if just one. */
  front: string | null;
  /** Old landing addresses: they show the pages until the new address is live, then forward to it. */
  forwards: HostState[];
}

type Row = { slug: string; site_domain: string | null; site_domain_landing: string; site_domain_root: boolean; site_domain_status: string | null; site_domain_front?: string | null; site_domain_forwards?: string[] };

const env = () => ({ appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "", siteDomain: process.env.SITE_DOMAIN?.toLowerCase() || undefined });

const toDomain = (r: Row): SiteDomain | null => (r.site_domain ? { domain: r.site_domain, landing: r.site_domain_landing, root: r.site_domain_root, verified: r.site_domain_status === "verified" } : null);

async function load(db: SupabaseClient, businessId: string): Promise<Row | null> {
  const { data } = await db.from("booking_pages").select("slug, site_domain, site_domain_landing, site_domain_root, site_domain_status, site_domain_front, site_domain_forwards").eq("business_id", businessId).maybeSingle();
  return (data as Row | null) ?? null;
}

/** The website's and landing pages' live addresses (the owner's domain once it works). */
export function urlsFor(row: Row): SiteUrls {
  return siteUrls(row.slug, env(), toDomain(row));
}

/** The One App addresses (before, or without, the owner's domain). */
export const oneAppUrls = (slug: string): SiteUrls => siteUrls(slug, env());

export async function siteUrlsFor(db: SupabaseClient, businessId: string): Promise<SiteUrls | null> {
  const row = await load(db, businessId);
  return row ? urlsFor(row) : null;
}

// ---- Vercel ---------------------------------------------------------------------------------

const vercel = () => {
  const token = process.env.VERCEL_API_TOKEN;
  const project = process.env.VERCEL_PROJECT_ID;
  if (!token || !project) return null;
  const team = process.env.VERCEL_TEAM_ID;
  return async (method: string, path: string, body?: unknown) => {
    const url = `https://api.vercel.com${path.replace("{project}", encodeURIComponent(project))}${team ? `${path.includes("?") ? "&" : "?"}teamId=${encodeURIComponent(team)}` : ""}`;
    const res = await fetch(url, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}), cache: "no-store" });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, json };
  };
};

/**
 * One host's status and missing records. Record names are relative to the registered domain (where
 * the owner manages DNS), so a subdomain like headaches.example.com gets a CNAME named "headaches",
 * never an A record on "@" (which would move their main site).
 */
async function hostState(call: ReturnType<typeof vercel>, h: { host: string; kind: "home" | "landing" }): Promise<HostState> {
  if (!call) return { ...h, ok: false, records: [pointingRecord(h.host)] };
  const [p, c] = await Promise.all([call("GET", `/v9/projects/{project}/domains/${h.host}`), call("GET", `/v6/domains/${h.host}/config`)]);
  const apex = typeof p.json.apexName === "string" && p.json.apexName ? p.json.apexName : guessApex(h.host);
  const pointing = pointingRecord(h.host, apex);
  const verification = Array.isArray(p.json.verification) ? (p.json.verification as { type: string; domain: string; value: string }[]) : [];
  const txt = verification.map((v) => ({ type: v.type, name: recordName(v.domain, apex), value: v.value }));
  const verified = p.ok && p.json.verified === true;
  const misconfigured = !c.ok || c.json.misconfigured !== false;
  return { ...h, ok: verified && !misconfigured, records: [...(misconfigured ? [pointing] : []), ...(verified ? [] : txt)] };
}

/** The domain, each host's status and the records still missing (fresh from Vercel). */
export async function siteDomainState(db: SupabaseClient, businessId: string): Promise<SiteDomainState | null> {
  const row = await load(db, businessId);
  const d = row && toDomain(row);
  if (!row || !d) return null;
  const call = vercel();
  const hosts = await Promise.all(domainHosts(d).map((h) => hostState(call, h).catch(() => ({ ...h, ok: false, records: [] }))));
  // Old addresses only need to keep pointing here; their state doesn't hold the new one back.
  const forwards = await Promise.all((row.site_domain_forwards ?? []).map((host) => hostState(call, { host, kind: "landing" }).catch(() => ({ host, kind: "landing" as const, ok: false, records: [] }))));
  const verified = !!call && hosts.every((h) => h.ok);
  if (call && verified !== d.verified) await db.from("booking_pages").update({ site_domain_status: verified ? "verified" : "pending" }).eq("business_id", businessId);
  return { ...d, verified: call ? verified : d.verified, hosts, automatic: !!call, front: row.site_domain_front ?? null, forwards };
}

/** Connects (or changes) the domain: saves it and adds its hosts to the Vercel project. */
export async function connectSiteDomain(db: SupabaseClient, businessId: string, input: { domain: string; landing: string; root: boolean; front?: string | null }): Promise<void> {
  const domain = cleanSiteDomain(input.domain);
  if (!domain) throw new Error("That doesn’t look like a domain — something like vanchiro.com");
  // A subdomain without the main website (it lives on Wix, Squarespace…) is only for landing
  // pages: they go on it directly (offers.example.com/<page>), never on go.offers.example.com.
  const landing = !input.root && guessApex(domain) !== domain ? "" : cleanLandingLabel(input.landing ?? "");
  // "" is valid (on the domain itself); only null means the label can't be used.
  if (landing === null) throw new Error("The landing pages’ subdomain can use letters, numbers and dashes — like go or offers");
  // On the top-level domain itself they'd take over the main website, which lives elsewhere.
  if (!landing && !input.root && guessApex(domain) === domain) throw new Error(`Pick a subdomain for the landing pages, like go (go.${domain}). Your main website stays where it is.`);
  const front = input.front && /^lp_[a-z0-9_]{1,40}$/.test(input.front) ? input.front : null;
  const old = await load(db, businessId);
  if (!old) throw new Error("Only owners and admins can connect a domain");
  const call = vercel();
  const before = toDomain(old);
  const next = { domain, landing, root: input.root };
  // Old landing addresses stay on (they forward to the new one, so ads keep working); other
  // hosts this change drops come off the project; new ones go on.
  // Only addresses that were live are kept: one that never worked has no links to keep.
  const forwards = forwardedHosts(before?.verified ? before : null, next, old.site_domain_forwards ?? []);
  const keep = new Set([...domainHosts(next).map((h) => h.host), ...forwards]);
  const had = [...(before ? domainHosts(before).map((h) => h.host) : []), ...(old.site_domain_forwards ?? [])];
  if (call) for (const host of had) if (!keep.has(host)) await call("DELETE", `/v9/projects/{project}/domains/${host}`).catch(() => undefined);
  const { error } = await db.from("booking_pages").update({ site_domain: domain, site_domain_landing: landing, site_domain_root: input.root, site_domain_front: front, site_domain_forwards: forwards, site_domain_status: "pending" }).eq("business_id", businessId);
  if (error) throw new Error(/duplicate|unique/i.test(error.message) ? "That domain is already connected to another business." : `Couldn’t save the domain: ${error.message}`);
  if (call) {
    for (const h of domainHosts(next)) {
      const r = await call("POST", "/v10/projects/{project}/domains", { name: h.host });
      const code = (r.json.error as { code?: string } | undefined)?.code;
      if (!r.ok && r.status !== 409 && code !== "domain_already_in_use_by_project" && code !== "domain_already_exists") {
        const msg = (r.json.error as { message?: string } | undefined)?.message;
        throw new Error(`Couldn’t add ${h.host}: ${msg ?? `error ${r.status}`}`);
      }
    }
  }
}

export async function disconnectSiteDomain(db: SupabaseClient, businessId: string): Promise<void> {
  const row = await load(db, businessId);
  const d = row && toDomain(row);
  const call = vercel();
  if (d && call) for (const host of [...domainHosts(d).map((h) => h.host), ...(row.site_domain_forwards ?? [])]) await call("DELETE", `/v9/projects/{project}/domains/${host}`).catch(() => undefined);
  await db.from("booking_pages").update({ site_domain: null, site_domain_status: null, site_domain_forwards: [] }).eq("business_id", businessId);
}

/** Stops forwarding one old landing address: it comes off the project and stops working. */
export async function dropForward(db: SupabaseClient, businessId: string, host: string): Promise<void> {
  const row = await load(db, businessId);
  if (!row?.site_domain_forwards?.includes(host)) return;
  const { error } = await db.from("booking_pages").update({ site_domain_forwards: row.site_domain_forwards.filter((h) => h !== host) }).eq("business_id", businessId);
  if (error) throw new Error(`Couldn’t save: ${error.message}`);
  const call = vercel();
  if (call) await call("DELETE", `/v9/projects/{project}/domains/${host}`).catch(() => undefined);
}
