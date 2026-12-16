import "server-only";
import { assertFeature } from "./billing";
import { resolveTxt } from "node:dns/promises";
import type { SupabaseClient } from "@supabase/supabase-js";
import { tenantDb } from "@/lib/supabase/tenant";
import { cleanLandingLabel, cleanSiteDomain, domainHosts, forwardedHosts, guessApex, hasOwnershipToken, ownershipHost, ownershipRecord, pointingRecord, recordName, siteUrls, type SiteDomain, type SiteUrls } from "@/engine/siteAddress";

/**
 * The owner's own domain for the website and landing pages. Each host (example.com, www, go.)
 * is added to this app's Vercel project, which issues its certificate; the owner adds the DNS
 * records shown. Links switch to the domain only once Vercel says every host works, so nothing
 * shared before then breaks.
 *
 * A host is only served once the business proved it controls the domain (TXT `_one-verify.<domain>`
 * with its token; `site_hosts`), so nobody can take over a domain by typing it first, or claim
 * www./go. of someone else's. Slug and domain columns are written only through the
 * connect/disconnect/verify functions (supabase/migrations/20270102000000_site_hosts.sql).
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
  /** The ownership TXT record was found (the domain is this business's). */
  owned: boolean;
  /** Another business already serves this domain. */
  taken: boolean;
  /** The landing page the landing address's front page opens (its id); null: the only one, if just one. */
  front: string | null;
  /** Old landing addresses: they show the pages until the new address is live, then forward to it. */
  forwards: HostState[];
}

type Row = {
  slug: string;
  site_domain: string | null;
  site_domain_landing: string;
  site_domain_root: boolean;
  site_domain_status: string | null;
  site_domain_token: string;
  site_domain_front?: string | null;
  site_domain_forwards?: string[];
};
type UrlRow = Pick<Row, "slug" | "site_domain" | "site_domain_landing" | "site_domain_root" | "site_domain_status">;

const env = () => ({ appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "", siteDomain: process.env.SITE_DOMAIN?.toLowerCase() || undefined });

const toDomain = (r: UrlRow): SiteDomain | null => (r.site_domain ? { domain: r.site_domain, landing: r.site_domain_landing, root: r.site_domain_root, verified: r.site_domain_status === "verified" } : null);

async function load(db: SupabaseClient, businessId: string): Promise<Row | null> {
  const { data } = await db.from("booking_pages").select("slug, site_domain, site_domain_landing, site_domain_root, site_domain_status, site_domain_token, site_domain_front, site_domain_forwards").eq("business_id", businessId).maybeSingle();
  return (data as Row | null) ?? null;
}

/** The website's and landing pages' live addresses (the owner's domain once it works). */
export function urlsFor(row: UrlRow): SiteUrls {
  return siteUrls(row.slug, env(), toDomain(row));
}

/** The Tailor Waves addresses (before, or without, the owner's domain). */
export const oneAppUrls = (slug: string): SiteUrls => siteUrls(slug, env());

export async function siteUrlsFor(db: SupabaseClient, businessId: string, appUrl?: string): Promise<SiteUrls | null> {
  const row = await load(db, businessId);
  if (!row) return null;
  // On the address in use (live, staging or a preview), unless the owner's domain or the site domain serves the pages.
  return appUrl ? siteUrls(row.slug, { ...env(), appUrl }, toDomain(row)) : urlsFor(row);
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
  const pointing = pointingRecord(h.host, apex, recommendedTarget(c.json));
  const verification = Array.isArray(p.json.verification) ? (p.json.verification as { type: string; domain: string; value: string }[]) : [];
  const txt = verification.map((v) => ({ type: v.type, name: recordName(v.domain, apex), value: v.value }));
  const verified = p.ok && p.json.verified === true;
  const misconfigured = !c.ok || c.json.misconfigured !== false;
  return { ...h, ok: verified && !misconfigured, records: [...(misconfigured ? [pointing] : []), ...(verified ? [] : txt)] };
}

/** Vercel's current recommended records for this project (rank 1), else the long-standing defaults. */
function recommendedTarget(config: Record<string, unknown>): { ip: string; cname: string } {
  type Rec = { rank?: number; value?: unknown };
  const best = (list: unknown) => (Array.isArray(list) ? (list as Rec[]).slice().sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0]?.value : undefined);
  const ipValue = best(config.recommendedIPv4);
  const ip = Array.isArray(ipValue) ? ipValue[0] : ipValue;
  const cname = best(config.recommendedCNAME);
  return {
    ip: typeof ip === "string" && ip ? ip : "76.76.21.21",
    cname: typeof cname === "string" && cname ? cname.replace(/\.$/, "") : "cname.vercel-dns.com",
  };
}

/** Whether the domain's ownership TXT record holds this business's token (fresh DNS lookup). */
async function ownsDomain(domain: string, token: string): Promise<boolean> {
  const txt = await resolveTxt(ownershipHost(domain)).catch(() => [] as string[][]);
  return hasOwnershipToken(txt, token);
}

/**
 * The domain, each host's status and the records still missing (fresh from DNS and Vercel).
 * Once the ownership record is found, the hosts are marked verified (and get served); links
 * switch to the domain once hosting also works.
 */
export async function siteDomainState(db: SupabaseClient, businessId: string): Promise<SiteDomainState | null> {
  const row = await load(db, businessId);
  const d = row && toDomain(row);
  if (!row || !d) return null;
  const call = vercel();
  const admin = tenantDb(businessId);
  const owned = await ownsDomain(d.domain, row.site_domain_token);
  let taken = false;
  if (owned) {
    const { error } = await admin.rpc("verify_site_domain", { p_business_id: businessId });
    if (error) taken = error.code === "23505";
    if (error && !taken) throw new Error(`Couldn’t verify the domain: ${error.message}`);
  }
  const proof = owned ? [] : [ownershipRecord(d.domain, row.site_domain_token)];
  const hosts = await Promise.all(
    domainHosts(d).map(async (h) => {
      const s = await hostState(call, h).catch(() => ({ ...h, ok: false, records: [] as HostState["records"] }));
      return { ...s, ok: s.ok && owned && !taken, records: [...proof, ...s.records] };
    }),
  );
  // Old addresses only need to keep pointing here; their state doesn't hold the new one back.
  const forwards = await Promise.all(
    (row.site_domain_forwards ?? []).map((host) => hostState(call, { host, kind: "landing" }).catch(() => ({ host, kind: "landing" as const, ok: false, records: [] }))),
  );
  // Without a Vercel token someone switches hosts on by hand and marks the domain verified.
  const verified = owned && !taken && (call ? hosts.every((h) => h.ok) : d.verified);
  if (call && verified !== d.verified) await admin.from("booking_pages").update({ site_domain_status: verified ? "verified" : "pending" }).eq("business_id", businessId);
  return { ...d, verified, hosts, automatic: !!call, owned, taken, front: row.site_domain_front ?? null, forwards };
}

/** Takes hosts no business claims any more off the Vercel project. */
async function release(call: ReturnType<typeof vercel>, hosts: unknown) {
  if (!call || !Array.isArray(hosts)) return;
  for (const host of hosts) if (typeof host === "string") await call("DELETE", `/v9/projects/{project}/domains/${host}`).catch(() => undefined);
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
  await assertFeature(businessId, "customDomain");
  const front = input.front && /^lp_[a-z0-9_]{1,40}$/.test(input.front) ? input.front : null;
  const old = await load(db, businessId);
  if (!old) throw new Error("Only owners and admins can connect a domain");
  const before = toDomain(old);
  const next = { domain, landing, root: input.root };
  const hosts = domainHosts(next);
  // Old landing addresses stay on (they forward to the new one, so ads keep working). Only
  // addresses that were live are kept: one that never worked has no links to keep.
  const forwards = forwardedHosts(before?.verified ? before : null, next, old.site_domain_forwards ?? []);
  // The database checks the role and that each forward was this business's, records the hosts
  // (unverified until the TXT record is found) and says which old hosts nobody uses any more.
  const { data: dropped, error } = await db.rpc("connect_site_domain", { p_business_id: businessId, p_domain: domain, p_landing: landing, p_root: input.root, p_hosts: hosts, p_forwards: forwards, p_front: front });
  if (error) throw new Error(error.code === "42501" ? "Only owners and admins can connect a domain" : `Couldn’t save the domain: ${error.message}`);
  const call = vercel();
  await release(call, dropped);
  if (call) {
    for (const h of hosts) {
      const r = await call("POST", "/v10/projects/{project}/domains", { name: h.host });
      // Already on this project (another business claims it too, or a retry) is fine: only the
      // business that proves ownership gets it served. In use anywhere else (another Vercel
      // account or project) is an error.
      if (!r.ok && !(r.status === 409 && (await call("GET", `/v9/projects/{project}/domains/${h.host}`)).ok)) {
        const msg = (r.json.error as { message?: string } | undefined)?.message;
        throw new Error(`Couldn’t add ${h.host}: ${msg ?? `error ${r.status}`}`);
      }
    }
  }
}

export async function disconnectSiteDomain(db: SupabaseClient, businessId: string): Promise<void> {
  const { data: dropped, error } = await db.rpc("disconnect_site_domain", { p_business_id: businessId });
  if (error) throw new Error(`Couldn’t disconnect the domain: ${error.message}`);
  await release(vercel(), dropped);
}

/** Stops forwarding one old landing address: it comes off the project and stops working. */
export async function dropForward(db: SupabaseClient, businessId: string, host: string): Promise<void> {
  const { data: dropped, error } = await db.rpc("drop_site_forward", { p_business_id: businessId, p_host: host });
  if (error) throw new Error(`Couldn’t save: ${error.message}`);
  await release(vercel(), dropped);
}
