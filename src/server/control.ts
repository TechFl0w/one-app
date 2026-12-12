import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { Blueprint, type Field } from "@/schema/blueprint";
import { insightsFrom, learnedAdvice, withLearnedFields, type HistoryEntry, type Insight } from "@/engine/learning";
import { getClaims, verifiedEmail } from "@/lib/auth";
import { buildOverview, type Overview } from "@/engine/controlOverview";
import { entitlementsFor, type SubscriptionRow } from "@/billing/entitlements";
import { billingEnabled } from "@/billing/plans";
import { freeAiAllowanceUsd } from "@/agent/models";
import { builtNotice, groupRequests, type FeatureRequestRow, type RequestGroup, type RequestStatus } from "@/engine/featureRequests";

/**
 * The control center: Tailor Waves' own people see every app their users built (setup only — never
 * a business's records), what owners change after setup, and approve what the system learns.
 * Access: signed-in users whose email is in PLATFORM_ADMIN_EMAILS.
 */

export const platformAdmins = () =>
  (process.env.PLATFORM_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

/** The signed-in platform admin, or a 404 for everyone else (the page doesn't exist for them). */
export const requirePlatformAdmin = cache(async (): Promise<{ userId: string; email: string }> => {
  // Only a *verified* email counts: anyone can add an unverified address to their account.
  const [{ data }, verified] = await Promise.all([getClaims(), verifiedEmail()]);
  const email = String(verified ?? "").toLowerCase();
  const userId = data?.claims.sub as string | undefined;
  if (!userId || !email || !platformAdmins().includes(email)) notFound();
  return { userId, email };
});

export interface AppSummary {
  id: string;
  name: string;
  type: string;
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
  const [bps, history, counts] = await Promise.all([
    latestBlueprints(admin),
    historyFor(admin),
    admin.rpc("platform_record_counts").then((r) => (r.error ? [] : ((r.data ?? []) as { business_id: string; n: number }[]))),
  ]);
  const recordCount = new Map(counts.map((c) => [c.business_id, Number(c.n)]));
  return (businesses ?? []).map((b) => {
    const cur = bps.get(b.id);
    const mine = history.filter((h) => h.businessId === b.id && h.source !== "system");
    return {
      id: b.id,
      name: b.name,
      type: b.type,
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
    };
  });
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
  const { data: history } = await admin.from("blueprint_history").select("id, source, summary, created_at, from_version, to_version, undoes").eq("business_id", id).order("created_at", { ascending: false }).limit(200);
  return { business: b, blueprint: bp, history: history ?? [] };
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

/** Integrity check results (launch plan item 15): businesses with findings first, with names. */
export async function loadIntegrity(businessId?: string) {
  await requirePlatformAdmin();
  const admin = createAdminClient();
  const { integrityOverview, integrityFindings } = await import("./integrity");
  const [overview, { data: names }] = await Promise.all([integrityOverview(admin), admin.from("businesses").select("id, name").limit(5000)]);
  const name = new Map((names ?? []).map((b) => [b.id as string, b.name as string]));
  const rows = overview.map((o) => ({ ...o, name: name.get(o.businessId) ?? o.businessId }));
  const findings = businessId && rows.some((r) => r.businessId === businessId) ? await integrityFindings(admin, businessId) : [];
  return { rows, unchecked: Math.max(0, name.size - rows.length), findings };
}

/** Everything owners wanted that the app couldn't do: assistant-reported requests plus Integrations catalog votes. */
export async function loadFeatureRequests(): Promise<RequestGroup[]> {
  await requirePlatformAdmin();
  const admin = createAdminClient();
  const [{ data: rows, error }, { data: votes }] = await Promise.all([
    admin.from("feature_requests").select("id, business_id, channel, source, kind, topic, detail, blocker, status, resolution, told_at, created_at, businesses(name, type)").order("created_at", { ascending: false }).limit(2000),
    admin.from("integration_requests").select("integration"),
  ]);
  if (error) throw new Error(`Couldn’t load requests: ${error.message}`);
  const catalog = [...(votes ?? []).reduce((m, v) => m.set(v.integration as string, (m.get(v.integration as string) ?? 0) + 1), new Map<string, number>())].map(([integration, n]) => ({ integration, votes: n }));
  return groupRequests(
    (rows ?? []).map((r) => {
      const b = (Array.isArray(r.businesses) ? r.businesses[0] : r.businesses) as { name?: string; type?: string } | null;
      return { id: r.id, businessId: r.business_id, businessName: b?.name ?? "—", businessType: b?.type ?? "—", channel: r.channel, kind: r.kind, topic: r.topic, detail: r.detail, blocker: r.blocker, status: r.status, createdAt: r.created_at, source: r.source, resolution: r.resolution, toldAt: r.told_at } as FeatureRequestRow;
    }),
    catalog,
  );
}

/**
 * Sets the status of every request with this topic (planned / done / declined, or back to new).
 * Built ("done"): every business that asked and wasn't told yet gets a notice, and its assistant
 * mentions it in the next chat. Returns how many businesses were told.
 */
export async function setRequestStatus(topic: string, status: RequestStatus, resolution?: string): Promise<{ told: number }> {
  await requirePlatformAdmin();
  const admin = createAdminClient();
  const match = topic.trim().replace(/[%_\\]/g, "\\$&");
  const note = resolution?.trim().slice(0, 300) || null;
  const { data: before, error: readError } = await admin.from("feature_requests").select("business_id, status").ilike("topic", match);
  if (readError) throw new Error(readError.message);
  const decided = status === "new" ? { decided_at: null, resolution: null, told_at: null } : { decided_at: new Date().toISOString(), ...(status === "done" ? { resolution: note } : {}) };
  const { error } = await admin.from("feature_requests").update({ status, ...decided }).ilike("topic", match).neq("status", status);
  if (error) throw new Error(error.message);
  if (status !== "done") return { told: 0 };
  const businesses = [...new Set((before ?? []).filter((r) => r.status !== "done").map((r) => r.business_id as string))];
  if (businesses.length) {
    const n = builtNotice(topic, note);
    const { error: noticeError } = await admin.from("notifications").upsert(
      businesses.map((business_id) => ({ business_id, key: n.key, message: n.message, link: n.link })),
      { onConflict: "business_id,key", ignoreDuplicates: true },
    );
    if (noticeError) console.error("built notices:", noticeError.message);
  }
  return { told: businesses.length };
}

/** Everything the Overview shows, for the last `days` days (and the period before, to compare). */
export async function loadOverview(days: number): Promise<{ overview: Overview; requests: RequestGroup[]; integrity: { businessId: string; name: string; findings: number; checkedAt: string }[]; pastDue: { id: string; name: string; status: string }[] }> {
  await requirePlatformAdmin();
  const admin = createAdminClient();
  const now = new Date();
  const since = new Date(now.getTime() - (2 * days + 1) * 86_400_000).toISOString();
  // Every row, a page at a time (the API returns at most 1,000 per request).
  const all = async (page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>) => {
    const rows: Record<string, unknown>[] = [];
    for (let from = 0; from < 200_000; from += 1000) {
      const { data, error } = await page(from, from + 999);
      if (error) throw new Error(`Couldn’t load the overview: ${error.message}`);
      rows.push(...((data ?? []) as Record<string, unknown>[]));
      if ((data?.length ?? 0) < 1000) break;
    }
    return { data: rows };
  };
  const [biz, subs, daily, monthly, credits, checks, requests] = await Promise.all([
    all((a, b) => admin.from("businesses").select("id, name, type, created_at").order("id").range(a, b)),
    all((a, b) => admin.from("subscriptions").select("business_id, status, plan, trial_end, current_period_end, cancel_at_period_end").order("business_id").range(a, b)),
    all((a, b) => admin.rpc("control_ai_daily", { p_since: since }).order("day").order("business_id").order("model").order("customer").range(a, b)),
    all((a, b) => admin.rpc("control_ai_monthly").order("business_id").order("month").range(a, b)),
    all((a, b) => admin.from("ai_credits").select("business_id, amount_usd, stripe_session_id, created_at").order("id").range(a, b)),
    admin.from("integrity_checks").select("business_id, findings, checked_at").gt("findings", 0).order("findings", { ascending: false }).limit(20),
    loadFeatureRequests(),
  ]);
  const businesses = (biz.data ?? []).map((b) => ({ id: b.id as string, name: b.name as string, type: b.type as string, createdAt: b.created_at as string }));
  const names = new Map(businesses.map((b) => [b.id, b.name]));
  const subRows = new Map((subs.data ?? []).map((s) => [s.business_id as string, s as unknown as SubscriptionRow]));
  const enabled = billingEnabled();
  const markup = Number(process.env.ONE_AI_CREDIT_MARKUP);
  const overview = buildOverview({
    now,
    days,
    businesses,
    plans: new Map([...subRows].map(([id, s]) => [id, { plan: s.plan ?? null, status: s.status }])),
    aiMonthlyFor: (id) => entitlementsFor(subRows.get(id) ?? null, { enabled }).aiMonthlyUsd,
    aiDaily: ((daily.data ?? []) as Record<string, unknown>[]).map((r) => ({
      day: String(r.day).slice(0, 10),
      businessId: r.business_id as string,
      model: r.model as string,
      customer: !!r.customer,
      turns: Number(r.turns),
      inputTokens: Number(r.input_tokens),
      outputTokens: Number(r.output_tokens),
      cacheReadTokens: Number(r.cache_read_tokens),
      cacheWriteTokens: Number(r.cache_write_tokens),
      cost: Number(r.cost_usd),
    })),
    aiMonthly: ((monthly.data ?? []) as Record<string, unknown>[]).map((r) => ({ businessId: r.business_id as string, month: String(r.month).slice(0, 10), cost: Number(r.cost_usd) })),
    credits: (credits.data ?? []).map((c) => ({ businessId: c.business_id as string, amount: Number(c.amount_usd), bought: !!c.stripe_session_id, createdAt: c.created_at as string })),
    creditMarkup: Number.isFinite(markup) && markup >= 1 ? markup : 1,
    legacyFree: freeAiAllowanceUsd(),
  });
  return {
    overview,
    requests,
    integrity: (checks.data ?? []).map((c) => ({ businessId: c.business_id as string, name: names.get(c.business_id as string) ?? "—", findings: Number(c.findings), checkedAt: c.checked_at as string })),
    pastDue: [...subRows].filter(([, s]) => ["past_due", "unpaid", "incomplete"].includes(s.status)).map(([id, s]) => ({ id, name: names.get(id) ?? "—", status: s.status })),
  };
}
