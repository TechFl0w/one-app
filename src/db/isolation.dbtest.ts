/**
 * Tenant isolation, checked for EVERY table, view and privileged function in the schema — read
 * from the catalog, so a new table, view or SECURITY DEFINER function fails here until it is
 * reviewed and listed below.
 *
 * Behaviour: a row for business A is put in every table that holds business data; then the owner
 * and staff of business B, and a signed-out visitor, try to read, change, delete, insert and move
 * rows into A. None of it may work.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { setupTestDb, testDbUrl, type TestDb } from "./testDb";

/**
 * Every table in `public`, and how members reach it. Adding a table means adding it here, which
 * means deciding this on purpose.
 * - "members": members of the business read/write rows through RLS policies (scoped by business_id).
 * - "server": no policies; only the service role (server code) touches it.
 */
const TABLES: Record<string, "members" | "server"> = {
  agent_pending_actions: "members",
  ai_credits: "members",
  ai_markups: "server",
  ai_usage: "members",
  api_tokens: "members",
  audit_log: "members",
  automation_jobs: "server",
  automation_runs: "members",
  blueprint_history: "members",
  blueprints: "members",
  booking_links: "members",
  booking_pages: "members",
  booking_slots: "server",
  business_email: "members",
  business_payments: "members",
  business_secrets: "server",
  businesses: "members",
  calendar_connections: "server",
  cnh_connections: "server",
  calendar_feeds: "members",
  table_access: "server",
  conversation_messages: "members",
  conversations: "members",
  document_counters: "server",
  document_links: "members",
  function_runs: "members",
  inbox_messages: "members",
  facebook_posts: "server",
  instagram_media: "server",
  integration_requests: "members",
  mailchimp_connections: "server",
  memberships: "members",
  meta_posts: "server",
  meta_webhook_events: "server",
  notifications: "members",
  outbound_messages: "members",
  owner_invites: "server",
  owner_conversations: "members",
  payments: "members",
  portal_links: "members",
  platform_bug_reports: "server",
  platform_learnings: "server",
  platform_settings: "server",
  public_ai_usage: "server",
  record_events: "server",
  record_fields: "server",
  record_order: "server",
  integrity_findings: "server",
  integrity_checks: "server",
  rate_limits: "server",
  deletion_log: "server",
  platform_admins: "server",
  social_comments: "server",
  social_connections: "server",
  social_posts: "server",
  social_stats: "server",
  stripe_events: "server",
  subscriptions: "members",
  system_heartbeats: "server",
  records: "members",
  site_hosts: "server",
  site_page_stats: "members",
  site_page_clicks: "members",
  site_snapshots: "members",
  staff_phones: "server",
  text_consents: "server",
  staff_text_links: "server",
  twilio_subaccounts: "server",
  whatsapp_lines: "members",
  whatsapp_templates: "members",
};

/** Tables with no business_id: who may see them. */
const PLATFORM_TABLES = new Set(["businesses", "platform_learnings", "public_ai_usage", "system_heartbeats", "deletion_log", "platform_admins", "platform_settings", "platform_bug_reports", "meta_webhook_events"]);

/**
 * SECURITY DEFINER functions (they bypass RLS) that signed-in users or visitors may call, and why
 * each is safe. Everything else that is SECURITY DEFINER must be callable by the service role only.
 */
const CALLABLE_DEFINERS: Record<string, { anon?: true; why: string }> = {
  business_secret_names: { why: "checks has_role(owner/admin) for the business; returns names only, never values" },
  connect_site_domain: { why: "checks has_role(owner/admin); hosts must be on the domain; routed only after verify (service role)" },
  disconnect_site_domain: { why: "checks has_role(owner/admin); only removes the caller's business's hosts" },
  drop_site_forward: { why: "checks has_role(owner/admin); only removes a forward from the caller's business" },
  aggregate_records: { why: "staff access: record_scope (membership, owner/admin or the table's staff access); hidden fields removed before filters run" },
  get_records: { why: "staff access: record_scope (membership, owner/admin or the table's staff access); hidden fields removed" },
  my_role: { why: "answers only the caller's own role in a business" },
  patch_record: { why: "staff access: record_scope; staff only on tables they may change, never hidden fields; other businesses: nothing" },
  query_records: { why: "staff access: record_scope; hidden fields removed before filters, search and sorts run" },
  record_positions: { why: "record_scope; only positions of records the caller may see, in the business asked about" },
  set_record_order: { why: "record_scope: only people who may change the table; only records of that business and table (their own where staff see only their own)" },
  record_scope: { why: "answers only what the caller may do with a table (used by the records insert policy)" },
  staff_file_kept: { why: "answers only whether a record-files object is kept from the calling staff member (used by the storage policies); true only for staff, about their own business" },
  create_business: { why: "creates a new business owned by the caller; touches no existing business" },
  has_role: { why: "membership check used by policies; answers only for the caller" },
  is_member: { why: "membership check used by policies; answers only for the caller" },
  is_platform_admin: { why: "says only whether the caller is a super admin; the table itself stays unreadable" },
  next_document_number: { why: "checks membership of the business before numbering" },
  site_for_host: { anon: true, why: "public site routing; returns only a verified host's public slug" },
};

// ---------------------------------------------------------------------------------------------

let t: TestDb;
let alice: string; // owner of A
let bob: string; // owner of B
let bobStaff: string; // staff at B
let A: string;
let B: string;

type Col = { column_name: string; data_type: string; udt_name: string; is_nullable: string; column_default: string | null; is_generated: string; is_identity: string };

const tablesWithBusinessId = () => Object.keys(TABLES).filter((n) => !PLATFORM_TABLES.has(n));
const ownerCol = (table: string) => (table === "businesses" ? "id" : "business_id");

/**
 * Values that satisfy each table's checks (the rest is filled from the column type). A value can
 * be a function of a per-business salt, for columns that must be unique.
 */
const hex = (n: number) => Array.from({ length: n }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");
const tok = () => hex(32);
type V = unknown | ((salt: string) => unknown);
const OVERRIDES: Record<string, Record<string, V>> = {
  agent_pending_actions: { status: "pending", origin: "chat" },
  ai_credits: { amount_usd: 5 },
  stripe_events: { id: () => `evt_${hex(16)}`, type: "test" },
  subscriptions: { status: "trial", plan: null, stripe_customer_id: null, stripe_subscription_id: null },
  ai_usage: { model: "test" },
  api_tokens: { token_hash: () => hex(64), name: "Test" },
  automation_jobs: { status: "queued" },
  automation_runs: { status: "done" },
  booking_links: { token: tok },
  booking_slots: { during: "[2026-01-01 10:00+00,2026-01-01 11:00+00)" },
  booking_pages: { slug: (s: string) => `test-${s}` },
  business_email: { from_name: "Test", slug: (s: string) => `mail-${s}`, custom_domain: (s: string) => `m${s}.com`, reply_mode: "owner", from_local: "hi", domain_status: "pending" },
  business_secrets: { host: "api.example.com", name: "KEY", header: "Authorization", prefix: "" },
  calendar_connections: { status: "ok", provider: "google" },
  cnh_connections: { status: "ok", environment: "stage" },
  calendar_feeds: { token: tok },
  conversation_messages: { author: "customer", direction: "in" },
  conversations: { customer_phone: () => `+1555${hex(7).replace(/[a-f]/g, "1")}`, agent_history: "[]", mode: "agent", channel: "whatsapp" },
  document_links: { token: tok },
  function_runs: { logs: "[]", token_hash: () => hex(64), function_id: "fn_test", trigger: "test", status: "ok" },
  instagram_media: { kind: "post" },
  meta_posts: { targets: "{facebook}", status: "posted" },
  integration_requests: { integration: "stripe" },
  mailchimp_connections: { status: "ok", audience_mode: "consent", api_endpoint: "https://us1.api.mailchimp.com" },
  outbound_messages: { status: "queued", channel: "email" },
  owner_invites: { email: (s: string) => `owner-${s}@example.com`, token_hash: () => hex(64), keep_inviter_as: "admin", free_days: 30, owner_name: null },
  owner_conversations: { transcript: "[]", history: "[]" },
  portal_links: { token: tok, table_id: "tbl_test" },
  payments: { currency: "USD", status: "pending", interval: "month", subscription_status: "active", amount: 10, kind: "payment" },
  record_events: { kind: "created" },
  record_fields: { table_id: "tbl_test" },
  record_order: { table_id: "tbl_test", field_id: "fld_test" },
  records: { table_id: "tbl_test", data: "{}" },
  site_hosts: { host: (s: string) => `h${s}.com`, kind: "home" },
  integrity_findings: { kind: "bad_value" },
  site_page_stats: { page_id: "home" },
  site_page_clicks: { page_id: "home", day: "2026-01-01", kind: "book", label: "Book" },
  site_snapshots: { section_id: "sec_test", key: () => hex(64), html: "" },
  social_comments: { platform: "youtube" },
  social_connections: { platform: "youtube" },
  social_posts: { platform: "youtube", title: "Test video", file_size: 1, file_path: "p" },
  social_stats: { platform: "youtube", subject: "channel" },
  text_consents: { status: "active", source: "booking", phone_e164: () => `+1555${hex(7).replace(/[a-f]/g, "2")}` },
  staff_phones: { status: "invited", name: "Sam", phone_e164: () => `+1555${hex(7).replace(/[a-f]/g, "2")}` },
  staff_text_links: { token: () => `tok${hex(16)}` },
  twilio_subaccounts: { account_sid: () => `AC${hex(32)}` },
  whatsapp_lines: { status: "none", phone_e164: () => `+1555${hex(7).replace(/[a-f]/g, "2")}` },
  whatsapp_templates: { status: "pending", template_key: "tpl_test" },
};

async function enumFirst(db: Client, udt: string): Promise<string | null> {
  const r = await db.query("select e.enumlabel from pg_enum e join pg_type ty on ty.oid = e.enumtypid where ty.typname = $1 order by e.enumsortorder limit 1", [udt]);
  return r.rows[0]?.enumlabel ?? null;
}

async function synth(db: Client, c: Col): Promise<unknown> {
  if (c.data_type === "uuid") return randomUUID();
  if (c.data_type === "jsonb" || c.data_type === "json") return "{}";
  if (c.data_type === "boolean") return false;
  if (/int|numeric|double|real/.test(c.data_type)) return 1;
  if (/timestamp|date/.test(c.data_type)) return new Date().toISOString();
  if (c.data_type === "ARRAY") return "{}";
  if (c.data_type === "USER-DEFINED") return enumFirst(db, c.udt_name);
  if (c.data_type === "bytea") return "\\x00";
  return `x${randomUUID().slice(0, 8)}`;
}

/** An INSERT for `table` owned by `business`, filling every required column. */
async function rowFor(db: Client, table: string, business: string, salt = ""): Promise<{ sql: string; values: unknown[] }> {
  const user = business === A ? alice : bob;
  const cols = (await db.query<Col>("select column_name, data_type, udt_name, is_nullable, column_default, is_generated, is_identity from information_schema.columns where table_schema = 'public' and table_name = $1 order by ordinal_position", [table])).rows;
  const names: string[] = [];
  const values: unknown[] = [];
  for (const c of cols) {
    if (c.is_generated === "ALWAYS" || c.is_identity === "YES") continue;
    const o = OVERRIDES[table]?.[c.column_name];
    const override = typeof o === "function" ? (o as (salt: string) => unknown)(salt.replace(/[^a-z0-9]/g, "") || "x") : o;
    if (c.column_name === ownerCol(table)) {
      names.push(c.column_name);
      values.push(business);
    } else if (override !== undefined) {
      names.push(c.column_name);
      values.push(override);
    } else if (c.is_nullable === "NO" && /current_user_id\(\)|auth\.uid\(\)/.test(c.column_default ?? "")) {
      // Defaults to the signed-in user: the business's own person.
      names.push(c.column_name);
      values.push(user);
    } else if (c.is_nullable === "NO" && c.column_default === null) {
      names.push(c.column_name);
      const v = await synth(db, c);
      values.push(typeof v === "string" && salt && c.data_type === "text" ? `${v}${salt}` : v);
    }
  }
  return { sql: `insert into public.${table} (${names.map((n) => `"${n}"`).join(", ")}) values (${names.map((_, i) => `$${i + 1}`).join(", ")})`, values };
}

/** Stores a row as the database owner, skipping foreign keys and triggers (only its business matters here). */
async function seed(table: string, business: string) {
  const { sql, values } = await rowFor(t.db, table, business, business.slice(0, 4));
  await t.db.query("begin");
  try {
    await t.db.query("set local session_replication_role = replica");
    await t.db.query(sql, values);
    await t.db.query("commit");
  } catch (e) {
    await t.db.query("rollback");
    throw new Error(`Couldn't store a test row in ${table}: ${(e as Error).message}. Add the missing values to OVERRIDES.`);
  }
}

const count = async (table: string, business: string) => Number((await t.db.query(`select count(*) from public.${table} where ${ownerCol(table)} = $1`, [business])).rows[0].count);

/** Runs `sql` as `uid` (null = signed out) and rolls back; returns rows affected, or the error code. */
async function attempt(uid: string | null, sql: string, values: unknown[] = []): Promise<number | string> {
  try {
    return await t.as(uid, async (c) => (await c.query(sql, values)).rowCount ?? 0);
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
}

describe.skipIf(!testDbUrl)("tenant isolation", () => {
  beforeAll(async () => {
    t = await setupTestDb();
    [alice, bob, bobStaff] = [await t.newUser(), await t.newUser(), await t.newUser()];
    A = await t.createBusiness(alice, "Alice's Salon");
    B = await t.createBusiness(bob, "Bob's Garage");
    await t.db.query("insert into public.memberships (business_id, user_id, role) values ($1, $2, 'staff')", [B, bobStaff]);
    const problems: string[] = [];
    for (const table of tablesWithBusinessId()) {
      for (const biz of [A, B]) {
        if ((await count(table, biz)) > 0) continue; // created with the business (blueprint, members, audit)
        await seed(table, biz).catch((e: Error) => problems.push(e.message));
      }
    }
    if (problems.length) throw new Error(problems.join("\n"));
  }, 120000);

  afterAll(async () => {
    await t?.close();
  });

  describe("schema", () => {
    it("every table is reviewed and listed, and has row-level security on", async () => {
      const rows = (await t.db.query("select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p') order by 1")).rows;
      expect(rows.map((r) => r.relname).sort(), "a table was added or removed: list it in TABLES").toEqual(Object.keys(TABLES).sort());
      expect(rows.filter((r) => !r.relrowsecurity).map((r) => r.relname)).toEqual([]);
    });

    it("server-only tables have no policies and no grants for signed-in users or visitors", async () => {
      for (const [table, kind] of Object.entries(TABLES)) {
        const p = Number((await t.db.query("select count(*) from pg_policies where schemaname = 'public' and tablename = $1", [table])).rows[0].count);
        if (kind === "server") {
          expect(p, `${table} has policies but is listed as server-only`).toBe(0);
          for (const role of ["anon", "authenticated"]) {
            const g = (await t.db.query("select has_table_privilege($1, $2, 'select') s, has_table_privilege($1, $2, 'insert') i, has_table_privilege($1, $2, 'update') u, has_table_privilege($1, $2, 'delete') d", [role, `public.${table}`])).rows[0];
            expect(Object.values(g).some(Boolean), `${role} has privileges on server-only ${table}`).toBe(false);
          }
        } else {
          expect(p, `${table} is listed for members but has no policies`).toBeGreaterThan(0);
        }
      }
    });

    it("no policy lets signed-out visitors in, and every member policy checks the business", async () => {
      const policies = (await t.db.query("select tablename, policyname, roles::text[] as roles, coalesce(qual, '') || ' ' || coalesce(with_check, '') as expr from pg_policies where schemaname = 'public'")).rows;
      for (const p of policies) {
        expect(p.roles, `${p.tablename}.${p.policyname} applies to visitors`).not.toContain("anon");
        expect(p.roles, `${p.tablename}.${p.policyname} applies to every role`).not.toContain("public");
        // Each policy must tie the row to the caller: membership of its business, or the caller's own id.
        expect(p.expr, `${p.tablename}.${p.policyname} doesn't check membership`).toMatch(/is_member\(|has_role\(|current_user_id\(\)|auth\.uid\(\)/);
      }
    });

    it("every view runs with the caller's permissions (RLS applies)", async () => {
      const views = (await t.db.query("select c.relname, c.reloptions from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('v', 'm')")).rows;
      for (const v of views) expect(v.reloptions ?? [], `view ${v.relname}`).toContain("security_invoker=true");
    });

    it("only reviewed SECURITY DEFINER functions are callable by signed-in users or visitors", async () => {
      const fns = (await t.db.query("select p.proname, has_function_privilege('authenticated', p.oid, 'execute') auth, has_function_privilege('anon', p.oid, 'execute') anon from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef")).rows;
      for (const f of fns) {
        const ok = CALLABLE_DEFINERS[f.proname];
        if (f.auth) expect(ok, `${f.proname} bypasses RLS and signed-in users can call it: review it and list it in CALLABLE_DEFINERS`).toBeDefined();
        if (f.anon) expect(ok?.anon, `${f.proname} bypasses RLS and visitors can call it`).toBe(true);
      }
    });
  });

  describe("another business's rows", () => {
    const tables = () => tablesWithBusinessId();

    it("are invisible to the other business's owner and staff, and to visitors", async () => {
      const leaks: string[] = [];
      for (const table of [...tables(), "businesses"]) {
        expect(await count(table, A), `no test row in ${table}`).toBeGreaterThan(0);
        for (const [who, uid] of [["bob", bob], ["bob's staff", bobStaff], ["visitor", null]] as const) {
          const r = await attempt(uid, `select 1 from public.${table} where ${ownerCol(table)} = $1`, [A]);
          if (r !== 0 && r !== "42501") leaks.push(`${who} reads ${r} row(s) of A in ${table}`);
        }
      }
      expect(leaks).toEqual([]);
    });

    it("can't be changed or deleted by the other business", async () => {
      const leaks: string[] = [];
      for (const table of [...tables(), "businesses"]) {
        for (const [who, uid] of [["bob", bob], ["bob's staff", bobStaff], ["visitor", null]] as const) {
          const u = await attempt(uid, `update public.${table} set ${ownerCol(table)} = ${ownerCol(table)} where ${ownerCol(table)} = $1`, [A]);
          if (u !== 0 && u !== "42501") leaks.push(`${who} updates ${u} row(s) of A in ${table}`);
          const d = await attempt(uid, `delete from public.${table} where ${ownerCol(table)} = $1`, [A]);
          if (d !== 0 && d !== "42501") leaks.push(`${who} deletes ${d} row(s) of A in ${table}`);
        }
      }
      expect(leaks).toEqual([]);
    });

    it("can't be added to by the other business", async () => {
      const leaks: string[] = [];
      for (const table of tables()) {
        const { sql, values } = await rowFor(t.db, table, A, "intruder");
        for (const [who, uid] of [["bob", bob], ["bob's staff", bobStaff], ["visitor", null]] as const) {
          const before = await count(table, A);
          const r = await attempt(uid, sql, values);
          // 42501: no privilege / row-level security refused it. Anything else (a check or a foreign
          // key failing first) proves nothing, so it counts as a leak until the test row is fixed.
          if (r !== "42501") leaks.push(`${who} inserting into ${table} for A: ${r}`);
          expect(await count(table, A)).toBe(before);
        }
      }
      expect(leaks).toEqual([]);
    });

    it("can't be created by moving the other business's own rows across", async () => {
      const leaks: string[] = [];
      for (const table of tables()) {
        const before = await count(table, A);
        for (const [who, uid] of [["bob", bob], ["bob's staff", bobStaff]] as const) {
          const r = await t
            .as(uid, async (c) => {
              await c.query(`update public.${table} set business_id = $1 where business_id = $2`, [A, B]);
              return Number((await c.query(`select count(*) from public.${table} where business_id = $1`, [A])).rows[0].count);
            })
            .catch((e: { code?: string }) => e.code ?? "error");
          if (typeof r === "number" && r > 0) leaks.push(`${who} moved rows of ${table} into A`);
        }
        expect(await count(table, A)).toBe(before);
      }
      expect(leaks).toEqual([]);
    });
  });

  describe("functions that bypass RLS", () => {
    it("refuse the other business", async () => {
      expect(await attempt(bob, "select public.business_secret_names($1)", [A])).not.toBe(1);
      const names = await t.as(bob, async (c) => (await c.query("select * from public.business_secret_names($1)", [A])).rows).catch(() => []);
      expect(names).toEqual([]);
      expect(await attempt(bob, "select public.next_document_number($1, 'doc_invoice')", [A])).toBe("42501");
      expect(await attempt(bob, "select public.disconnect_site_domain($1)", [A])).toBe("42501");
      expect(await attempt(bob, "select public.drop_site_forward($1, 'x.a.com')", [A])).toBe("42501");
      expect(await attempt(bob, "select public.connect_site_domain($1, 'a.com', 'go', true, '[{\"host\":\"a.com\",\"kind\":\"home\"}]'::jsonb)", [A])).toBe("42501");
      expect(await attempt(bob, "select public.has_role($1, '{owner}')", [A])).toBe(1);
      expect((await t.as(bob, async (c) => (await c.query("select public.is_member($1) m", [A])).rows[0].m))).toBe(false);
    });
  });
});
