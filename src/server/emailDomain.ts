import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resendClient } from "./email";

/**
 * Sending from the business's own domain: register it with Resend, show the DNS records the
 * owner adds at their domain provider, and check them. Until it's verified, mail keeps going out
 * from the shared address, so nothing breaks while DNS catches up.
 */

export interface DnsRecord {
  type: string;
  name: string;
  value: string;
  priority?: number;
  ok: boolean;
}

export interface DomainState {
  domain: string;
  fromLocal: string;
  status: "pending" | "verified" | "failed";
  records: DnsRecord[];
}

const DOMAIN_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** "https://www.StudioMila.ca/" → "studiomila.ca"; null when it isn't a domain. */
export function cleanDomain(input: string): string | null {
  const d = input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
  return DOMAIN_RE.test(d) && d.length <= 253 ? d : null;
}

const resend = () => {
  const r = resendClient();
  if (!r) throw new Error("Email isn’t set up on this server yet");
  return r;
};

const statusOf = (s: string | undefined): DomainState["status"] => (s === "verified" ? "verified" : s === "failed" || s === "partially_failed" ? "failed" : "pending");

async function load(db: SupabaseClient, businessId: string) {
  const { data } = await db.from("business_email").select("custom_domain, from_local, resend_domain_id, domain_status").eq("business_id", businessId).maybeSingle();
  return data as { custom_domain: string | null; from_local: string; resend_domain_id: string | null; domain_status: DomainState["status"] | null } | null;
}

/** The domain, its records and status (fresh from Resend). Null when there's none. */
export async function domainState(db: SupabaseClient, businessId: string): Promise<DomainState | null> {
  const row = await load(db, businessId);
  if (!row?.custom_domain || !row.resend_domain_id) return null;
  const { data, error } = await resend().domains.get(row.resend_domain_id);
  if (error || !data) return { domain: row.custom_domain, fromLocal: row.from_local, status: row.domain_status ?? "pending", records: [] };
  const status = statusOf(data.status);
  if (status !== row.domain_status) await db.from("business_email").update({ domain_status: status }).eq("business_id", businessId);
  return {
    domain: row.custom_domain,
    fromLocal: row.from_local,
    status,
    records: (data.records ?? []).map((r) => ({ type: r.type, name: r.name, value: r.value, ...("priority" in r && r.priority !== undefined ? { priority: r.priority } : {}), ok: r.status === "verified" })),
  };
}

export async function addDomain(db: SupabaseClient, businessId: string, input: string, fromLocal: string): Promise<void> {
  const domain = cleanDomain(input);
  if (!domain) throw new Error("That doesn’t look like a domain — something like studiomila.ca");
  const local = fromLocal.trim().toLowerCase() || "bookings";
  if (!/^[a-z0-9][a-z0-9._-]{0,40}$/.test(local)) throw new Error("The part before the @ can use letters, numbers, dots and dashes");
  const old = await load(db, businessId);
  if (old?.resend_domain_id && old.custom_domain === domain) {
    await db.from("business_email").update({ from_local: local }).eq("business_id", businessId);
    return;
  }
  if (old?.resend_domain_id) await resend().domains.remove(old.resend_domain_id).catch(() => undefined);
  const { data, error } = await resend().domains.create({ name: domain });
  if (error || !data) {
    const m = error?.message ?? "";
    // The platform's plan is full: the owner can't fix that, so don't tell them to upgrade.
    if (/limit|upgrade|plan/i.test(m)) {
      console.error("resend domain limit reached", m);
      throw new Error("Sending from your own domain isn’t available right now — your emails keep going out with your business name. Please try again later or contact us.");
    }
    throw new Error(/already/i.test(m) ? "That domain is already connected to another account." : `Couldn’t add the domain: ${m || "unknown error"}`);
  }
  const { error: e2 } = await db.from("business_email").update({ custom_domain: domain, from_local: local, resend_domain_id: data.id, domain_status: statusOf(data.status) }).eq("business_id", businessId);
  if (e2) throw new Error(`Couldn’t save the domain: ${e2.message}`);
}

/** Asks Resend to look up the records now (after the owner added them). */
export async function checkDomain(db: SupabaseClient, businessId: string): Promise<DomainState | null> {
  const row = await load(db, businessId);
  if (row?.resend_domain_id) await resend().domains.verify(row.resend_domain_id).catch(() => undefined);
  return domainState(db, businessId);
}

export async function removeDomain(db: SupabaseClient, businessId: string): Promise<void> {
  const row = await load(db, businessId);
  if (row?.resend_domain_id) await resend().domains.remove(row.resend_domain_id).catch(() => undefined);
  await db.from("business_email").update({ custom_domain: null, resend_domain_id: null, domain_status: null }).eq("business_id", businessId);
}
