import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "./admin";
import { isBusinessFilePath } from "@/lib/files";

/**
 * A service-role client locked to one business. Use it instead of `createAdminClient()` whenever
 * the business is known (public pages, generated code, webhooks after they found the business):
 * - every select / update / delete gets `business_id = <id>` added (on `businesses`: `id = <id>`),
 *   so a forgotten `.eq("business_id", …)` can't read or change another business's rows;
 * - every insert / upsert gets the business id, and a row naming another business is refused;
 * - RPCs must name the business (`p_business_id`, or `p_business` / `bid`) and it must be this one;
 * - storage paths must be inside the business's folder;
 * - tables that aren't business data (platform tables) can't be reached at all.
 * It still bypasses RLS within the business, so role checks stay the caller's job.
 */
export class TenantScopeError extends Error {}

/**
 * Tables reachable through a tenant client, and the column that holds the business. Not here:
 * platform tables (no business), and site_hosts — a host is verified only by verify_site_domain
 * after the DNS ownership check, never by writing the table.
 */
const TENANT_TABLES: Record<string, string> = {
  businesses: "id",
  agent_pending_actions: "business_id",
  ai_credits: "business_id",
  ai_usage: "business_id",
  subscriptions: "business_id",
  api_tokens: "business_id",
  audit_log: "business_id",
  automation_jobs: "business_id",
  automation_runs: "business_id",
  blueprint_history: "business_id",
  blueprints: "business_id",
  booking_links: "business_id",
  booking_pages: "business_id",
  booking_slots: "business_id",
  business_email: "business_id",
  business_payments: "business_id",
  business_secrets: "business_id",
  calendar_connections: "business_id",
  calendar_feeds: "business_id",
  conversation_messages: "business_id",
  conversations: "business_id",
  current_blueprints: "business_id",
  document_counters: "business_id",
  document_links: "business_id",
  portal_links: "business_id",
  function_runs: "business_id",
  inbox_messages: "business_id",
  facebook_posts: "business_id",
  instagram_media: "business_id",
  integration_requests: "business_id",
  mailchimp_connections: "business_id",
  cnh_connections: "business_id",
  memberships: "business_id",
  meta_posts: "business_id",
  notifications: "business_id",
  outbound_messages: "business_id",
  // Team invites (Settings › Team); the shop-owner handover uses the raw client in the control center.
  owner_invites: "business_id",
  owner_conversations: "business_id",
  payments: "business_id",
  record_events: "business_id",
  records: "business_id",
  site_page_stats: "business_id",
  site_page_clicks: "business_id",
  site_snapshots: "business_id",
  social_comments: "business_id",
  social_connections: "business_id",
  social_posts: "business_id",
  social_stats: "business_id",
  staff_phones: "business_id",
  staff_text_links: "business_id",
  text_consents: "business_id",
  twilio_subaccounts: "business_id",
  whatsapp_lines: "business_id",
  whatsapp_templates: "business_id",
};

type Row = Record<string, unknown>;

function stamp(rows: Row | Row[], key: string, businessId: string, table: string): Row | Row[] {
  const one = (r: Row) => {
    if (r[key] !== undefined && r[key] !== businessId) throw new TenantScopeError(`Refused: a ${table} row for another business`);
    return { ...r, [key]: businessId };
  };
  return Array.isArray(rows) ? rows.map(one) : one(rows);
}

function scopedTable(client: SupabaseClient, table: string, businessId: string) {
  const key = TENANT_TABLES[table];
  if (!key) throw new TenantScopeError(`Refused: ${table} isn't business data`);
  const q = client.from(table);
  return {
    select: (...args: Parameters<typeof q.select>) => q.select(...args).eq(key, businessId),
    update: (values: Row, opts?: Parameters<typeof q.update>[1]) => {
      if (values[key] !== undefined && values[key] !== businessId) throw new TenantScopeError(`Refused: moving a ${table} row to another business`);
      return q.update(values, opts).eq(key, businessId);
    },
    delete: (opts?: Parameters<typeof q.delete>[0]) => q.delete(opts).eq(key, businessId),
    insert: (rows: Row | Row[], opts?: Parameters<typeof q.insert>[1]) => q.insert(stamp(rows, key, businessId, table) as Row, opts),
    upsert: (rows: Row | Row[], opts?: Parameters<typeof q.upsert>[1]) => q.upsert(stamp(rows, key, businessId, table) as Row, opts),
  };
}

const STORAGE_PATH_METHODS = new Set(["upload", "update", "download", "createSignedUrl", "createSignedUploadUrl", "uploadToSignedUrl", "getPublicUrl", "info", "exists"]);

function scopedBucket(client: SupabaseClient, bucket: string, businessId: string) {
  const b = client.storage.from(bucket);
  const check = (path: unknown) => {
    if (typeof path !== "string" || !isBusinessFilePath(businessId, path)) throw new TenantScopeError("Refused: a file outside this business's folder");
  };
  // A folder inside the business's own: "<id>", "<id>/<table>" or "<id>/<table>/<file id>".
  const checkFolder = (path: unknown) => {
    const parts = typeof path === "string" ? path.split("/") : [];
    if (parts[0] !== businessId || parts.length > 3 || parts.some((p) => !p || p === "." || p === "..")) throw new TenantScopeError("Refused: a folder outside this business's");
  };
  return new Proxy(b, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver);
      if (typeof v !== "function") return v;
      const name = String(prop);
      return (...args: unknown[]) => {
        if (STORAGE_PATH_METHODS.has(name)) check(args[0]);
        else if (name === "list") checkFolder(args[0]);
        else if (name === "remove" || name === "createSignedUrls") (Array.isArray(args[0]) ? args[0] : [args[0]]).forEach(check);
        else if (name === "move" || name === "copy") [args[0], args[1]].forEach(check);
        else throw new TenantScopeError(`Refused: storage.${name} on a tenant client`);
        return (v as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}

/** Locks an existing service-role client to one business (exported for tests). */
export function scopeToBusiness(client: SupabaseClient, businessId: string): SupabaseClient {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(businessId)) throw new TenantScopeError("Refused: not a business id");
  const scoped = {
    from: (table: string) => scopedTable(client, table, businessId),
    rpc: (fn: string, params: Row = {}, opts?: Parameters<SupabaseClient["rpc"]>[2]) => {
      // Business-scoped functions name their business p_business_id (a few older ones p_business or bid).
      const named = ["p_business_id", "p_business", "bid"].filter((k) => k in params);
      if (!named.length || named.some((k) => params[k] !== businessId)) throw new TenantScopeError(`Refused: ${fn} for another business`);
      return client.rpc(fn, params, opts);
    },
    storage: { from: (bucket: string) => scopedBucket(client, bucket, businessId) },
    tenantBusinessId: businessId,
  };
  // Code written for SupabaseClient (records.ts, ownerBackend.ts…) takes it unchanged; anything
  // else on the client (auth admin, channels, schema()) is deliberately missing.
  return scoped as unknown as SupabaseClient;
}

/** A service-role client that can only reach `businessId`'s data. */
export function tenantDb(businessId: string, source: Parameters<typeof createAdminClient>[0] = "automation", opts: Parameters<typeof createAdminClient>[1] = {}): SupabaseClient {
  return scopeToBusiness(createAdminClient(source, opts), businessId);
}
