import "server-only";
import { moduleOf } from "@/modules/registry";
import { createAdminClient } from "@/lib/supabase/admin";
import { Blueprint, type Field } from "@/schema/blueprint";
import { insightsFrom, learnedAdvice, withLearnedFields, type HistoryEntry, type Insight } from "@/engine/learning";
import { notFound } from "next/navigation";
import { requireSuperAdmin } from "./superAdmin";
import { monthRange, spendByBusiness, spendByModel, type SpendRow } from "@/billing/aiSpend";
import { effectiveMarkup, shopPrice, type MarkupSource } from "@/billing/markup";
import { groupAppEmails, type AccountRow, type AppEmail, type InviteRow as EmailInviteRow, type MemberRow, type Person } from "@/engine/appEmails";

/**
 * The control center: Tailor Waves' own people see every app their users built (setup only — never
 * a business's records), what owners change after setup, and approve what the system learns.
 * Access: super admins (a verified email in PLATFORM_ADMIN_EMAILS, or a row in platform_admins).
 */

import { platformAdmins } from "./superAdminRule";
export { platformAdmins };

/** The signed-in super admin (see ./superAdmin), or a 404 for everyone else (the page doesn't exist for them). */
export const requirePlatformAdmin = requireSuperAdmin;

export interface AppSummary {
  id: string;
  name: string;
  type: string;
  /** Its industry module (src/modules); `moduleGuessed` for apps made before modules. */
  module: string;
  moduleGuessed: boolean;
  createdAt: string;
  version: number;
  tables: number;
  pages: number;
  components: number;
  automations: number;
  records: number;
  ownerChanges: number;
  aiChanges: number;
  lastChangeAt?: string;
  /** Who signs in, who's invited, and the outside accounts the shop connected (see appEmails). */
  emails: AppEmail[];
}

const parseBp = (json: unknown): Blueprint | null => {
  const r = Blueprint.safeParse(json);
  return r.success ? r.data : null;
};

async function latestBlueprints(admin: ReturnType<typeof createAdminClient>, ids?: string[]) {
  let q = admin.from("blueprints").select("business_id, version, json").order("version", { ascending: false });
  if (ids) q = q.in("business_id", ids);
  const { data, error } = await q.limit(5000);
  if (error) throw new Error(error.message);
  const out = new Map<string, { version: number; bp: Blueprint | null }>();
  for (const r of data ?? []) if (!out.has(r.business_id)) out.set(r.business_id, { version: r.version, bp: parseBp(r.json) });
  return out;
}

async function historyFor(admin: ReturnType<typeof createAdminClient>, ids?: string[]): Promise<HistoryEntry[]> {
  let q = admin.from("blueprint_history").select("id, business_id, source, created_at, undoes, change_set, inverse").order("created_at", { ascending: true });
  if (ids) q = q.in("business_id", ids);
  const { data, error } = await q.limit(20000);
  if (error) throw new Error(error.message);
  return (data ?? []).map((h) => ({ id: h.id, businessId: h.business_id, source: h.source, createdAt: h.created_at, undoes: h.undoes, changeSet: h.change_set ?? {}, inverse: h.inverse ?? {} }));
}

/** Every business with the size of its app and how much its owner changed it. */
export async function listApps(): Promise<AppSummary[]> {
  await requirePlatformAdmin();
  const admin = createAdminClient();
  const { data: businesses, error } = await admin.from("businesses").select("id, name, type, created_at").order("created_at", { ascending: false }).limit(2000);
  if (error) throw new Error(error.message);
  const [bps, history, counts, emails] = await Promise.all([
    latestBlueprints(admin),
    historyFor(admin),
    admin.rpc("platform_record_counts").then((r) => (r.error ? [] : ((r.data ?? []) as { business_id: string; n: number }[]))),
    appEmails(admin),
  ]);
  const recordCount = new Map(counts.map((c) => [c.business_id, Number(c.n)]));
  return (businesses ?? []).map((b) => {
    const cur = bps.get(b.id);
    const mine = history.filter((h) => h.businessId === b.id && h.source !== "system");
    return {
      id: b.id,
      name: b.name,
      type: b.type,
      ...(() => {
        const m = cur?.bp ? moduleOf(cur.bp) : null;
        return { module: m?.module.label ?? "—", moduleGuessed: m?.inferred ?? false };
      })(),
      createdAt: b.created_at,
      version: cur?.version ?? 0,
      tables: cur?.bp?.tables.length ?? 0,
      pages: cur?.bp?.pages.filter((p) => !p.recordOf).length ?? 0,
      components: cur?.bp?.components?.length ?? 0,
      automations: cur?.bp?.automations.length ?? 0,
      records: recordCount.get(b.id) ?? 0,
      ownerChanges: mine.filter((h) => h.source === "ui").length,
      aiChanges: mine.filter((h) => h.source === "ai").length,
      lastChangeAt: mine.at(-1)?.createdAt,
      emails: emails.get(b.id) ?? [],
    };
  });
}

/** Names and emails from the sign-in service, 100 ids per call (ids are all the database keeps). */
async function signInPeople(ids: string[]): Promise<Map<string, Person>> {
  const out = new Map<string, Person>();
  const unique = [...new Set(ids)];
  if (!unique.length) return out;
  const { clerkClient } = await import("@clerk/nextjs/server");
  const clerk = await clerkClient();
  for (let i = 0; i < unique.length; i += 100) {
    const batch = unique.slice(i, i + 100);
    const { data } = await clerk.users.getUserList({ userId: batch, limit: 100 }).catch((e) => {
      console.error("control.people_lookup_failed", e);
      return { data: [] };
    });
    for (const u of data) {
      out.set(u.id, { email: u.primaryEmailAddress?.emailAddress ?? u.emailAddresses[0]?.emailAddress ?? null, name: [u.firstName, u.lastName].filter(Boolean).join(" ") || null });
    }
  }
  return out;
}

/**
 * Every email connected to each app: people who sign in (memberships), open invites, and the
 * outside accounts the shop linked (Google Calendar, YouTube, Mailchimp, CNH, its email settings).
 * One query per table for all apps (or just `ids`); a table that fails to load is left out, not fatal.
 */
async function appEmails(admin: ReturnType<typeof createAdminClient>, ids?: string[]): Promise<Map<string, AppEmail[]>> {
  const rows = async <T,>(table: string, columns: string): Promise<T[]> => {
    let q = admin.from(table).select(columns);
    if (ids) q = q.in("business_id", ids);
    if (table === "owner_invites") q = q.is("accepted_at", null).is("revoked_at", null);
    const { data, error } = await q.limit(10000);
    if (error) {
      console.error("control.app_emails_failed", table, error.message);
      return [];
    }
    return (data ?? []) as T[];
  };
  const [members, invites, calendars, socials, mailchimp, cnh, email] = await Promise.all([
    rows<MemberRow>("memberships", "business_id, user_id, role"),
    rows<EmailInviteRow>("owner_invites", "business_id, email, owner_name, role, expires_at"),
    rows<{ business_id: string; account_email: string | null; status: string }>("calendar_connections", "business_id, account_email, status"),
    rows<{ business_id: string; platform: string; account_email: string | null; status: string }>("social_connections", "business_id, platform, account_email, status"),
    rows<{ business_id: string; account_email: string | null; status: string }>("mailchimp_connections", "business_id, account_email, status"),
    rows<{ business_id: string; account_email: string | null; status: string }>("cnh_connections", "business_id, account_email, status"),
    rows<{ business_id: string; owner_email: string | null; custom_domain: string | null; from_local: string | null; domain_status: string | null }>("business_email", "business_id, owner_email, custom_domain, from_local, domain_status"),
  ]);
  const PLATFORM: Record<string, string> = { youtube: "YouTube" };
  const accounts: AccountRow[] = [
    ...calendars.map((c) => ({ business_id: c.business_id, service: "Google Calendar", email: c.account_email, status: c.status })),
    ...socials.map((c) => ({ business_id: c.business_id, service: PLATFORM[c.platform] ?? c.platform, email: c.account_email, status: c.status })),
    ...mailchimp.map((c) => ({ business_id: c.business_id, service: "Mailchimp", email: c.account_email, status: c.status })),
    ...cnh.map((c) => ({ business_id: c.business_id, service: "CNH FieldOps", email: c.account_email, status: c.status })),
    ...email.map((e) => ({ business_id: e.business_id, service: "Email settings", email: e.owner_email })),
    ...email
      .filter((e) => e.custom_domain)
      .map((e) => ({ business_id: e.business_id, service: "Sends email from", email: `${e.from_local ?? "bookings"}@${e.custom_domain}`, status: e.domain_status === "verified" ? "ok" : "error" })),
  ];
  return groupAppEmails({ members, invites, accounts, people: await signInPeople(members.map((m) => m.user_id)) });
}

/** One business's app: its current setup and the story of how it changed. */
export async function loadApp(id: string) {
  await requirePlatformAdmin();
  const admin = createAdminClient();
  const { data: b } = await admin.from("businesses").select("id, name, type, created_at").eq("id", id).maybeSingle();
  if (!b) notFound();
  const bps = await latestBlueprints(admin, [id]);
  const bp = bps.get(id)?.bp;
  if (!bp) notFound();
  const [{ data: history }, emails] = await Promise.all([
    admin.from("blueprint_history").select("id, source, summary, created_at, from_version, to_version, undoes").eq("business_id", id).order("created_at", { ascending: false }).limit(200),
    appEmails(admin, [id]),
  ]);
  return { business: b, blueprint: bp, history: history ?? [], emails: emails.get(id) ?? [] };
}

export interface LearningRow {
  id: string;
  business_type: string;
  pattern: string;
  kind: string;
  text: string;
  payload: { tableLabel: string; field: Field } | null;
  status: "advice" | "template" | "dismissed";
  businesses: number;
  decided_at: string;
}

/** Patterns across all apps (newest decisions attached) — what to fold back into the system. */
export async function loadInsights(): Promise<{ insights: (Insight & { decision?: LearningRow })[]; types: { type: string; count: number }[]; decided: LearningRow[] }> {
  await requirePlatformAdmin();
  const admin = createAdminClient();
  const { data: businesses } = await admin.from("businesses").select("id, type").limit(5000);
  const list = (businesses ?? []) as { id: string; type: string }[];
  const [bps, history, { data: decided }] = await Promise.all([latestBlueprints(admin), historyFor(admin), admin.from("platform_learnings").select("*").order("decided_at", { ascending: false })]);
  const blueprints = new Map([...bps].filter(([, v]) => v.bp).map(([k, v]) => [k, v.bp!]));
  const byKey = new Map(((decided ?? []) as LearningRow[]).map((d) => [`${d.business_type}::${d.pattern}`, d]));
  const insights = insightsFrom(list, history, blueprints).map((i) => ({ ...i, decision: byKey.get(`${i.businessType}::${i.key}`) }));
  const types = [...list.reduce((m, b) => m.set(b.type, (m.get(b.type) ?? 0) + 1), new Map<string, number>())].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count);
  return { insights, types, decided: (decided ?? []) as LearningRow[] };
}

/** Approve a pattern as builder advice or as a template addition (fields), or dismiss it. */
export async function decideLearning(input: { businessType: string; pattern: string; kind: string; text: string; payload?: unknown; businesses: number; status: LearningRow["status"] | "undecided" }) {
  const { userId } = await requirePlatformAdmin();
  const admin = createAdminClient();
  if (input.status === "undecided") {
    await admin.from("platform_learnings").delete().eq("business_type", input.businessType).eq("pattern", input.pattern);
    return;
  }
  if (input.status === "template" && input.kind !== "field") throw new Error("Only fields can be added to templates for now.");
  const { error } = await admin.from("platform_learnings").upsert(
    {
      business_type: input.businessType.slice(0, 60),
      pattern: input.pattern.slice(0, 300),
      kind: input.kind.slice(0, 30),
      text: input.text.slice(0, 500),
      payload: input.status === "template" ? (input.payload ?? null) : null,
      status: input.status,
      businesses: input.businesses,
      decided_by: userId,
      decided_at: new Date().toISOString(),
    },
    { onConflict: "business_type,pattern" },
  );
  if (error) throw new Error(error.message);
}

/** Approved learnings for a business type (used when building a new app and by the builder). */
export async function approvedLearnings(businessType: string): Promise<{ advice: string; fields: { tableLabel: string; field: Field }[] }> {
  try {
    const admin = createAdminClient();
    const { data } = await admin.from("platform_learnings").select("text, status, payload").eq("business_type", businessType).in("status", ["advice", "template"]).order("businesses", { ascending: false }).limit(40);
    const rows = (data ?? []) as { text: string; status: string; payload: { tableLabel: string; field: Field } | null }[];
    return {
      advice: learnedAdvice(businessType, rows.map((r) => r.text)),
      fields: rows.filter((r) => r.status === "template" && r.payload?.field).map((r) => r.payload!),
    };
  } catch {
    // Learnings are a bonus: never block building or chatting on them.
    return { advice: "", fields: [] };
  }
}

/** A freshly built template plus the fields owners of that type approved-ly always add. */
export async function withLearnings(bp: Blueprint): Promise<Blueprint> {
  const { fields } = await approvedLearnings(bp.business.type);
  if (!fields.length) return bp;
  const next = withLearnedFields(bp, fields);
  return Blueprint.safeParse(next).success ? next : bp;
}

/**
 * Integrity check results (launch plan item 15): businesses with findings first, with names, each
 * with its assessment (the stored AI one while it matches the findings, else the built-in one).
 */
export async function loadIntegrity(businessId?: string) {
  await requirePlatformAdmin();
  const admin = createAdminClient();
  const { integrityOverview, integrityFindings, integrityGroups } = await import("./integrity");
  const { rulesAssessment, verdictOf } = await import("@/engine/integrityAssess");
  const [overview, { data: names }] = await Promise.all([integrityOverview(admin), admin.from("businesses").select("id, name").limit(5000)]);
  const name = new Map((names ?? []).map((b) => [b.id as string, b.name as string]));
  const rows = await Promise.all(
    overview.map(async (o) => {
      const base = { ...o, name: name.get(o.businessId) ?? o.businessId };
      if (!o.findings) return { ...base, groups: [], assessment: null, stale: false, verdict: null };
      const { groups, key } = await integrityGroups(admin, o.businessId);
      const fresh = !!o.assessment && o.assessmentKey === key;
      const assessment = fresh ? o.assessment! : rulesAssessment(groups, o.checkedAt);
      return { ...base, groups, assessment, stale: !!o.assessment && !fresh, verdict: verdictOf(assessment.groups) };
    }),
  );
  const findings = businessId && rows.some((r) => r.businessId === businessId) ? await integrityFindings(admin, businessId) : [];
  return { rows, unchecked: Math.max(0, name.size - rows.length), findings };
}

/** "Run check now": every business checked again (staging has no nightly run), then assessed where findings changed. */
export async function runIntegrityNow() {
  await requirePlatformAdmin();
  const started = Date.now();
  const admin = createAdminClient();
  const { integrityTick, assessChanged } = await import("./integrity");
  const tick = await integrityTick(admin, { force: true, budgetMs: 35_000 });
  const assessed = await assessChanged(admin, { deadline: started + 50_000 });
  return { ...tick, ...assessed };
}

/** Ask the AI again about one business's findings. */
export async function reassessIntegrity(businessId: string) {
  await requirePlatformAdmin();
  const { assessBusiness } = await import("./integrity");
  return assessBusiness(createAdminClient(), businessId);
}

/** The markup for all shops as set here (null: not set, so the server default applies). */
async function readPlatformMarkup(admin: ReturnType<typeof createAdminClient>): Promise<number | null> {
  const { data, error } = await admin.from("platform_settings").select("value").eq("key", "ai_markup").maybeSingle();
  if (error) throw new Error(`Couldn’t read the markup: ${error.message}`);
  return typeof data?.value === "number" ? data.value : null;
}

/**
 * The control center's AI spend for a month: every business's cost (owner and customer turns
 * apart) and what it's charged at its markup, the model mix, AI credit bought and granted, and the
 * public demo and template pick. Costs are what Anthropic charges Tailor Waves.
 */
export async function loadPlatformAiSpend(month?: unknown) {
  await requirePlatformAdmin();
  const range = monthRange(month);
  const admin = createAdminClient();
  const since = range.start.toISOString();
  const until = range.end.toISOString();
  const [spend, credits, publicUse, platformMarkup, shopMarkups, allShops] = await Promise.all([
    admin.rpc("platform_ai_spend", { p_since: since, p_until: until }),
    admin.from("ai_credits").select("business_id, amount_usd, stripe_session_id").gte("created_at", since).lt("created_at", until).limit(20000),
    admin.from("public_ai_usage").select("kind, visitor, cost_usd, calls").gte("day", since.slice(0, 10)).lt("day", until.slice(0, 10)).limit(50000),
    readPlatformMarkup(admin),
    admin.from("ai_markups").select("business_id, markup").limit(5000),
    admin.from("businesses").select("id, name").order("name").limit(2000),
  ]);
  if (spend.error) throw new Error(`Couldn’t read AI spend: ${spend.error.message}`);
  if (shopMarkups.error) throw new Error(`Couldn’t read shop markups: ${shopMarkups.error.message}`);
  const rows = (spend.data ?? []) as SpendRow[];
  const businesses = spendByBusiness(rows);

  const ownMarkup = new Map<string, number>((shopMarkups.data ?? []).map((r) => [String(r.business_id), Number(r.markup)] as const));
  const forAll = effectiveMarkup({ platform: platformMarkup });
  const markupOf = (id: string): { markup: number; source: MarkupSource } => effectiveMarkup({ shop: ownMarkup.get(id), platform: platformMarkup });

  const bought = new Map<string, number>();
  const granted = new Map<string, number>();
  for (const c of credits.data ?? []) {
    const into = c.stripe_session_id ? bought : granted;
    into.set(c.business_id, (into.get(c.business_id) ?? 0) + Number(c.amount_usd ?? 0));
  }
  const nameOf = new Map<string, string>((allShops.data ?? []).map((b) => [String(b.id), String(b.name)] as const));
  const ids = [...new Set([...businesses.map((b) => b.businessId), ...bought.keys(), ...granted.keys()])];

  const pub = { demo: { cost: 0, calls: 0 }, pick: { cost: 0, calls: 0 }, setup: { cost: 0, calls: 0 } };
  // Website setup's AI step (free setup, capped per business): what each business's setup cost.
  const setupBy = new Map<string, { cost: number; calls: number }>();
  for (const p of publicUse.data ?? []) {
    const k = p.kind === "demo" ? "demo" : p.kind === "setup" ? "setup" : "pick";
    pub[k].cost += Number(p.cost_usd ?? 0);
    pub[k].calls += Number(p.calls ?? 0);
    if (k === "setup") {
      const id = String(p.visitor ?? "").replace(/^b_/, "");
      const was = setupBy.get(id) ?? { cost: 0, calls: 0 };
      setupBy.set(id, { cost: was.cost + Number(p.cost_usd ?? 0), calls: was.calls + Number(p.calls ?? 0) });
    }
  }

  const priced = <T extends { businessId: string; cost: number }>(b: T) => {
    const m = markupOf(b.businessId);
    return { ...b, markup: m.markup, markupSource: m.source, charged: shopPrice(b.cost, m.markup) };
  };
  const withCredits = businesses.map((b) => priced({ ...b, name: nameOf.get(b.businessId) ?? "(deleted business)", creditBought: bought.get(b.businessId) ?? 0, creditGranted: granted.get(b.businessId) ?? 0 }));
  // Businesses that bought or were given credit this month without using the assistant.
  for (const id of ids)
    if (!businesses.some((b) => b.businessId === id))
      withCredits.push(
        priced({
          businessId: id,
          name: nameOf.get(id) ?? "(deleted business)",
          cost: 0,
          ownerCost: 0,
          customerCost: 0,
          turns: 0,
          requests: 0,
          fallbackRequests: 0,
          tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          models: {},
          creditBought: bought.get(id) ?? 0,
          creditGranted: granted.get(id) ?? 0,
        }),
      );

  const cost = businesses.reduce((a, b) => a + b.cost, 0);
  const charged = withCredits.reduce((a, b) => a + b.charged, 0);
  return {
    range,
    businesses: withCredits,
    models: spendByModel(rows),
    publicUse: pub,
    /** Website setup's AI step this month, per business (Tailor Waves pays; capped at $2 a site). */
    setupUse: [...setupBy].map(([businessId, u]) => ({ businessId, name: nameOf.get(businessId) ?? "(deleted business)", ...u })).sort((a, b) => b.cost - a.cost),
    markup: { ...forAll, setHere: platformMarkup },
    /** Every shop, for setting a markup on one that hasn't used the assistant this month. */
    shops: (allShops.data ?? []).map((b) => ({ id: String(b.id), name: String(b.name), markup: ownMarkup.get(String(b.id)) ?? null })),
    totals: {
      cost,
      charged,
      margin: charged - cost,
      ownerCost: businesses.reduce((a, b) => a + b.ownerCost, 0),
      customerCost: businesses.reduce((a, b) => a + b.customerCost, 0),
      turns: businesses.reduce((a, b) => a + b.turns, 0),
      requests: businesses.reduce((a, b) => a + b.requests, 0),
      fallbackRequests: businesses.reduce((a, b) => a + b.fallbackRequests, 0),
      publicCost: pub.demo.cost + pub.pick.cost,
      /** Credit is stored as the AI cost it buys. */
      creditBought: [...bought.values()].reduce((a, v) => a + v, 0),
      /** About what buyers paid for that credit, at each shop's markup today. */
      creditPaid: [...bought.entries()].reduce((a, [id, v]) => a + shopPrice(v, markupOf(id).markup), 0),
      creditGranted: [...granted.values()].reduce((a, v) => a + v, 0),
    },
  };
}

/** Sets the markup for all shops (null: back to the server default). */
export async function setPlatformAiMarkup(markup: number | null): Promise<void> {
  const me = await requirePlatformAdmin();
  const admin = createAdminClient();
  const { error } =
    markup === null
      ? await admin.from("platform_settings").delete().eq("key", "ai_markup")
      : await admin.from("platform_settings").upsert({ key: "ai_markup", value: markup, updated_at: new Date().toISOString(), updated_by: (me.email || me.userId).slice(0, 320) }, { onConflict: "key" });
  if (error) throw new Error(`Couldn’t save the markup: ${error.message}`);
}

/** Sets one shop's own markup (null: it follows the markup for all shops). */
export async function setShopAiMarkup(businessId: string, markup: number | null): Promise<void> {
  const me = await requirePlatformAdmin();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(businessId)) throw new Error("Pick a shop.");
  const admin = createAdminClient();
  const { error } =
    markup === null
      ? await admin.from("ai_markups").delete().eq("business_id", businessId)
      : await admin.from("ai_markups").upsert({ business_id: businessId, markup, updated_at: new Date().toISOString(), updated_by: (me.email || me.userId).slice(0, 320) }, { onConflict: "business_id" });
  if (error) throw new Error(`Couldn’t save the shop’s markup: ${error.message}`);
}

// ---------- super admins (Control center › Super admins) ----------

export interface SuperAdminRow {
  userId: string | null;
  email: string | null;
  name: string | null;
  /** "list": in platform_admins, removable here; "server": in PLATFORM_ADMIN_EMAILS (Vercel). */
  source: "list" | "server";
  addedAt: string | null;
  you: boolean;
}

/** Everyone who is a super admin: the list kept here, and the emails set on the server. */
export async function listSuperAdmins(): Promise<SuperAdminRow[]> {
  const me = await requirePlatformAdmin();
  const { data, error } = await createAdminClient().from("platform_admins").select("user_id, email, added_at").order("added_at", { ascending: true });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { user_id: string; email: string | null; added_at: string }[];
  const { clerkClient } = await import("@clerk/nextjs/server");
  const clerk = await clerkClient();
  const users = rows.length ? (await clerk.users.getUserList({ userId: rows.map((r) => r.user_id), limit: 100 }).catch(() => ({ data: [] }))).data : [];
  const byId = new Map(users.map((u) => [u.id, u]));
  const listed: SuperAdminRow[] = rows.map((r) => {
    const u = byId.get(r.user_id);
    return {
      userId: r.user_id,
      email: u?.primaryEmailAddress?.emailAddress ?? r.email,
      name: u ? [u.firstName, u.lastName].filter(Boolean).join(" ") || null : null,
      source: "list",
      addedAt: r.added_at,
      you: r.user_id === me.userId,
    };
  });
  const seen = new Set(listed.map((r) => (r.email ?? "").toLowerCase()));
  const server: SuperAdminRow[] = platformAdmins()
    .filter((e) => !seen.has(e))
    .map((e) => ({ userId: null, email: e, name: null, source: "server", addedAt: null, you: e === me.email }));
  return [...listed, ...server];
}

/** Makes someone a super admin by email. They need a Tailor Waves account on this server first. */
export async function addSuperAdmin(rawEmail: string): Promise<{ ok: true; email: string } | { ok: false; error: string }> {
  const me = await requirePlatformAdmin();
  const email = rawEmail.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) return { ok: false, error: "Enter their email address." };
  const { clerkClient } = await import("@clerk/nextjs/server");
  const clerk = await clerkClient();
  // emailAddress matches loosely, so keep exact, verified matches only.
  const found = (await clerk.users.getUserList({ emailAddress: [email], limit: 10 })).data.filter((u) =>
    u.emailAddresses.some((e) => e.emailAddress.toLowerCase() === email && e.verification?.status === "verified"),
  );
  if (!found.length) return { ok: false, error: "No Tailor Waves account uses that email yet. Ask them to sign up once, then add them here." };
  if (found.length > 1) return { ok: false, error: "More than one account uses that email. Ask them which one they sign in with." };
  const { error } = await createAdminClient()
    .from("platform_admins")
    .upsert({ user_id: found[0].id, email, note: `Added by ${me.email || me.userId}`.slice(0, 200) }, { onConflict: "user_id" });
  if (error) return { ok: false, error: error.message };
  return { ok: true, email };
}

/** Takes someone off the list. Not yourself (so the last super admin can't lock everyone out). */
export async function removeSuperAdmin(userId: string): Promise<{ ok: boolean; error?: string }> {
  const me = await requirePlatformAdmin();
  if (userId === me.userId) return { ok: false, error: "You can’t remove yourself. Ask another super admin." };
  const { error } = await createAdminClient().from("platform_admins").delete().eq("user_id", userId);
  return error ? { ok: false, error: error.message } : { ok: true };
}

// ---------- shops' own numbers (staff texts / local number add-on) ----------

export interface OwnNumberRow {
  businessId: string;
  shop: string;
  phone: string;
  registeredAt: string | null;
}

/** Shops with their own number, for super admins to mark registered once the carriers approve it. */
export async function listOwnNumbers(): Promise<OwnNumberRow[]> {
  await requireSuperAdmin();
  const admin = createAdminClient();
  const { data } = await admin.from("whatsapp_lines").select("business_id, phone_e164, texts_registered_at").not("phone_e164", "is", null);
  const rows = (data ?? []) as { business_id: string; phone_e164: string; texts_registered_at: string | null }[];
  if (!rows.length) return [];
  const { data: shops } = await admin.from("businesses").select("id, name").in("id", rows.map((r) => r.business_id));
  const names = new Map(((shops ?? []) as { id: string; name: string }[]).map((b) => [b.id, b.name]));
  return rows
    .map((r) => ({ businessId: r.business_id, shop: names.get(r.business_id) ?? "Shop", phone: r.phone_e164, registeredAt: r.texts_registered_at }))
    .sort((a, b) => Number(!!a.registeredAt) - Number(!!b.registeredAt) || a.shop.localeCompare(b.shop));
}
