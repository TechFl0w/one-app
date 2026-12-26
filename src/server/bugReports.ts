import "server-only";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { automationSignals, chatSignals, functionSignals, type BugSignal, type ChatConversation } from "@/engine/bugSignals";
import { stampHeartbeat } from "./health";

/**
 * Bug fix requests: what owners ran into, collected from their assistant chats, failed runs and
 * problems the assistant filed, then sorted and fixed by Claude Code (.github/workflows/bug-fixer.yml,
 * on the owner of Tailor Waves' own Claude subscription) through /api/bugs. Platform-wide.
 */

export const BUG_STATUSES = ["new", "bug", "feature", "template", "noise", "fixed", "duplicate"] as const;
export const FIX_STATUSES = ["none", "queued", "working", "pr", "failed", "skipped"] as const;

export interface BugReport {
  id: string;
  source: BugSignal["source"];
  business_id: string | null;
  business_name: string | null;
  title: string;
  detail: string;
  context: string | null;
  occurred_at: string;
  status: (typeof BUG_STATUSES)[number];
  severity: "high" | "medium" | "low" | null;
  reason: string | null;
  duplicate_of: string | null;
  triaged_at: string | null;
  fix_status: (typeof FIX_STATUSES)[number];
  fix_note: string | null;
  pr_url: string | null;
  decided_by: string | null;
  updated_at: string;
}

const COLUMNS = "id, source, business_id, business_name, title, detail, context, occurred_at, status, severity, reason, duplicate_of, triaged_at, fix_status, fix_note, pr_url, decided_by, updated_at";
/** How far back a first collection looks; later ones only add what's new (keys never repeat). */
const LOOK_BACK_DAYS = 60;

const toRow = (s: BugSignal) => ({
  source: s.source,
  source_key: s.sourceKey,
  business_id: s.businessId,
  business_name: s.businessName?.slice(0, 200) ?? null,
  title: s.title.slice(0, 200),
  detail: s.detail.slice(0, 4000),
  context: s.context?.slice(0, 4000) ?? null,
  occurred_at: s.occurredAt,
});

/** Files what's new in chats and failed runs (test businesses left out). Returns how many were new. */
export async function collectBugSignals(): Promise<number> {
  const admin = createAdminClient();
  const since = new Date(Date.now() - LOOK_BACK_DAYS * 86_400_000).toISOString();
  const { data: businesses, error } = await admin.from("businesses").select("id, name, is_test").limit(5000);
  if (error) throw new Error(error.message);
  const real = new Map((businesses ?? []).filter((b) => !b.is_test).map((b) => [b.id as string, b.name as string]));
  const [chats, autos, fns] = await Promise.all([
    admin.from("owner_conversations").select("id, business_id, transcript").gte("updated_at", since).limit(2000),
    admin.from("automation_runs").select("business_id, automation_id, error, at, test").not("error", "is", null).gte("at", since).limit(5000),
    admin.from("function_runs").select("business_id, function_id, status, error, started_at").eq("status", "error").gte("started_at", since).limit(5000),
  ]);
  for (const r of [chats, autos, fns]) if (r.error) throw new Error(r.error.message);
  const conversations: ChatConversation[] = (chats.data ?? [])
    .filter((c) => real.has(c.business_id))
    .map((c) => ({ id: c.id, businessId: c.business_id, businessName: real.get(c.business_id)!, transcript: Array.isArray(c.transcript) ? c.transcript : [] }));
  const signals = [
    ...chatSignals(conversations),
    ...automationSignals(
      (autos.data ?? []).filter((r) => real.has(r.business_id) && !r.test).map((r) => ({ businessId: r.business_id, businessName: real.get(r.business_id)!, what: r.automation_id, error: r.error ?? "", at: r.at })),
    ),
    ...functionSignals(
      (fns.data ?? []).filter((r) => real.has(r.business_id)).map((r) => ({ businessId: r.business_id, businessName: real.get(r.business_id)!, what: r.function_id, error: r.error || r.status, at: r.started_at })),
    ),
  ];
  if (!signals.length) return 0;
  const { data: added, error: insertError } = await admin
    .from("platform_bug_reports")
    .upsert(signals.map(toRow), { onConflict: "source_key", ignoreDuplicates: true })
    .select("id");
  if (insertError) throw new Error(insertError.message);
  return added?.length ?? 0;
}

/** A problem the assistant (in the app or an AI app) couldn't fix for an owner. */
export async function fileAssistantReport(business: { id: string; name: string }, input: { title: string; detail: string; context?: string }) {
  const admin = createAdminClient();
  // A chat stuck in a loop shouldn't flood the list: 10 a day per business is plenty.
  const { count } = await admin
    .from("platform_bug_reports")
    .select("id", { count: "exact", head: true })
    .eq("business_id", business.id)
    .eq("source", "assistant")
    .gte("created_at", new Date(Date.now() - 86_400_000).toISOString());
  if ((count ?? 0) >= 10) throw new Error("Enough problems were passed on today; the team will look at those first.");
  const { error } = await admin.from("platform_bug_reports").insert(
    toRow({
      source: "assistant",
      sourceKey: `assistant:${crypto.randomUUID()}`,
      businessId: business.id,
      businessName: business.name,
      title: input.title,
      detail: input.detail,
      context: input.context ?? null,
      occurredAt: new Date().toISOString(),
    }),
  );
  if (error) throw new Error(error.message);
}

/** Everything for the control center, newest first. */
export async function listBugReports(): Promise<{ reports: BugReport[]; lastRun: { at: string; details: Record<string, unknown> } | null }> {
  const admin = createAdminClient();
  const [{ data, error }, { data: beat }] = await Promise.all([
    admin.from("platform_bug_reports").select(COLUMNS).order("occurred_at", { ascending: false }).limit(1000),
    admin.from("system_heartbeats").select("at, details").eq("name", "bug-fixer").maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  return { reports: (data ?? []) as BugReport[], lastRun: beat ? { at: beat.at, details: (beat.details ?? {}) as Record<string, unknown> } : null };
}

/** What Claude Code should look at: reports to sort, and bugs waiting for a fix. */
export async function pendingForFixer() {
  const admin = createAdminClient();
  const collected = await collectBugSignals();
  const [toSort, toFix, known] = await Promise.all([
    admin.from("platform_bug_reports").select(COLUMNS).eq("status", "new").order("occurred_at", { ascending: true }).limit(40),
    admin.from("platform_bug_reports").select(COLUMNS).eq("fix_status", "queued").order("occurred_at", { ascending: true }).limit(5),
    // Open bugs already known, so a new report can be marked a duplicate of one.
    admin.from("platform_bug_reports").select("id, title, status, fix_status, pr_url").in("status", ["bug", "feature"]).order("occurred_at", { ascending: false }).limit(200),
  ]);
  for (const r of [toSort, toFix, known]) if (r.error) throw new Error(r.error.message);
  await stampHeartbeat(admin, "bug-fixer", { collected, toSort: toSort.data?.length ?? 0, toFix: toFix.data?.length ?? 0 });
  return { collected, to_sort: toSort.data ?? [], to_fix: toFix.data ?? [], known_open: known.data ?? [] };
}

/** What Claude Code may change on a report. */
export const FixerUpdate = z.strictObject({
  status: z.enum(BUG_STATUSES).optional(),
  severity: z.enum(["high", "medium", "low"]).nullable().optional(),
  reason: z.string().trim().min(1).max(2000).optional(),
  duplicate_of: z.string().uuid().nullable().optional(),
  fix_status: z.enum(FIX_STATUSES).optional(),
  fix_note: z.string().trim().max(2000).nullable().optional(),
  pr_url: z
    .string()
    .regex(/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/[0-9]+$/)
    .nullable()
    .optional(),
});

export async function updateFromFixer(id: string, raw: unknown) {
  if (!z.string().uuid().safeParse(id).success) throw new Error("invalid id");
  const patch = FixerUpdate.parse(raw);
  const admin = createAdminClient();
  const { data: cur, error: readError } = await admin.from("platform_bug_reports").select("decided_by, status").eq("id", id).maybeSingle();
  if (readError) throw new Error(readError.message);
  if (!cur) throw new Error("not found");
  // A super admin's "not a bug" stands: the fixer doesn't sort it back in.
  if (cur.decided_by && cur.status === "noise" && patch.status && patch.status !== "noise") delete patch.status;
  const { error } = await admin
    .from("platform_bug_reports")
    .update({ ...patch, ...(patch.status && patch.status !== "new" ? { triaged_at: new Date().toISOString() } : {}), updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(error.message);
}

/** A super admin's call from the control center. */
export async function decideBugReport(id: string, action: "fix" | "not_bug" | "reopen", by: string) {
  if (!z.string().uuid().safeParse(id).success) throw new Error("invalid id");
  const patch =
    action === "fix"
      ? { status: "bug", fix_status: "queued", fix_note: null }
      : action === "not_bug"
        ? { status: "noise", fix_status: "skipped", reason: "Marked not a bug in the control center." }
        : { status: "new", fix_status: "none", severity: null, reason: null, triaged_at: null, pr_url: null, fix_note: null };
  const admin = createAdminClient();
  const { error } = await admin
    .from("platform_bug_reports")
    .update({ ...patch, decided_by: action === "reopen" ? null : by, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(error.message);
}
