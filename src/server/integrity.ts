import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { upgradeStoredBlueprints } from "./blueprints";
import { Blueprint } from "@/schema/blueprint";
import { groupFindings, groupsKey, rulesAssessment, type Assessment, type FindingGroup, type RemovedTable } from "@/engine/integrityAssess";

/**
 * The nightly integrity check (launch plan item 15). Each business is checked by the database
 * (check_business_integrity) and its findings replace the previous ones; the control center shows
 * them. Businesses checked longest ago go first, within a time budget, so a big night carries on
 * the next one. Also runs the blueprint format upgrade (item 17), which is a no-op until a bump.
 */
export const FINDING_KINDS = {
  bad_value: "Values that don’t fit their field",
  duplicate: "Repeats in a unique field",
  orphan_table: "Records of a removed table",
  missing_file: "Files missing from storage",
  unused_file: "Stored files no record uses",
} as const;
export type FindingKind = keyof typeof FINDING_KINDS;

const RECHECK_AFTER_MS = 20 * 3600_000;

export async function integrityTick(admin: SupabaseClient, opts: { budgetMs?: number; now?: Date; force?: boolean } = {}) {
  const started = Date.now();
  const now = opts.now ?? new Date();
  const upgrade = await upgradeStoredBlueprints(admin);
  const [{ data: businesses, error: e1 }, { data: checks, error: e2 }] = await Promise.all([
    admin.from("businesses").select("id").limit(100_000),
    admin.from("integrity_checks").select("business_id, checked_at").limit(100_000),
  ]);
  if (e1 || e2) throw new Error(`Could not list businesses: ${(e1 ?? e2)!.message}`);
  const last = new Map((checks ?? []).map((c) => [c.business_id as string, Date.parse(c.checked_at)]));
  const due = (businesses ?? [])
    .map((b) => ({ id: b.id as string, at: last.get(b.id) ?? 0 }))
    .filter((b) => opts.force || now.getTime() - b.at > RECHECK_AFTER_MS)
    .sort((a, b) => a.at - b.at);
  let checked = 0;
  let findings = 0;
  const failed: string[] = [];
  for (const b of due) {
    if (Date.now() - started > (opts.budgetMs ?? 50_000)) break;
    const { data, error } = await admin.rpc("check_business_integrity", { p_business_id: b.id });
    if (error) {
      failed.push(b.id);
      console.error("integrity check", b.id, error.message);
      continue;
    }
    checked += 1;
    findings += Number(data ?? 0);
  }
  return { checked, remaining: due.length - checked - failed.length, findings, failed, upgraded: upgrade.upgraded, upgradeFailed: upgrade.failed };
}

export interface IntegrityFinding {
  kind: FindingKind;
  tableId: string | null;
  recordId: string | null;
  fieldId: string | null;
  detail: string;
  foundAt: string;
}

/** Per business: when it was last checked, its findings by kind and its stored assessment (businesses with findings first). */
export async function integrityOverview(admin: SupabaseClient) {
  const [{ data: checks, error }, { data: rows }] = await Promise.all([
    admin.from("integrity_checks").select("business_id, checked_at, findings, assessment, assessment_key").order("findings", { ascending: false }).limit(5000),
    admin.from("integrity_findings").select("business_id, kind").limit(50_000),
  ]);
  if (error) throw new Error(error.message);
  const byKind = new Map<string, Partial<Record<FindingKind, number>>>();
  for (const r of rows ?? []) {
    const m = byKind.get(r.business_id) ?? {};
    m[r.kind as FindingKind] = (m[r.kind as FindingKind] ?? 0) + 1;
    byKind.set(r.business_id, m);
  }
  return (checks ?? []).map((c) => ({
    businessId: c.business_id as string,
    checkedAt: c.checked_at as string,
    findings: Number(c.findings),
    byKind: byKind.get(c.business_id) ?? {},
    assessment: (c.assessment ?? null) as Assessment | null,
    assessmentKey: (c.assessment_key ?? null) as string | null,
  }));
}

export async function integrityFindings(admin: SupabaseClient, businessId: string): Promise<IntegrityFinding[]> {
  const { data, error } = await admin
    .from("integrity_findings")
    .select("kind, table_id, record_id, field_id, detail, found_at")
    .eq("business_id", businessId)
    .order("kind")
    .order("id")
    .limit(2000);
  if (error) throw new Error(error.message);
  return (data ?? []).map((f) => ({ kind: f.kind, tableId: f.table_id, recordId: f.record_id, fieldId: f.field_id, detail: f.detail, foundAt: f.found_at }));
}

/** When each removed table left the setup, and its name then (the latest removal wins). */
async function removedTables(admin: SupabaseClient, businessId: string): Promise<Map<string, RemovedTable>> {
  const { data } = await admin
    .from("blueprint_history")
    .select("created_at, change_set, inverse")
    .eq("business_id", businessId)
    .order("created_at", { ascending: true })
    .limit(5000);
  const out = new Map<string, RemovedTable>();
  for (const h of data ?? []) {
    const ops = (h.change_set?.ops ?? []) as { op?: string; tableId?: string }[];
    const inverse = (h.inverse?.ops ?? []) as { op?: string; table?: { id?: string; label?: string } }[];
    for (const op of ops) {
      if (op.op !== "removeTable" || !op.tableId) continue;
      const label = inverse.find((i) => i.op === "addTable" && i.table?.id === op.tableId)?.table?.label ?? op.tableId;
      out.set(op.tableId, { label, removedAt: h.created_at as string });
    }
  }
  return out;
}

/** One business's findings, grouped and judged, with what the assessment needs. */
export async function integrityGroups(admin: SupabaseClient, businessId: string, now = new Date()): Promise<{ groups: FindingGroup[]; key: string; name: string; type?: string }> {
  const [findings, { data: bpRow }, { data: biz }, removed] = await Promise.all([
    integrityFindings(admin, businessId),
    admin.from("current_blueprints").select("json").eq("business_id", businessId).maybeSingle(),
    admin.from("businesses").select("name").eq("id", businessId).maybeSingle(),
    removedTables(admin, businessId),
  ]);
  const parsed = Blueprint.safeParse(bpRow?.json);
  const bp = parsed.success ? parsed.data : null;
  const groups = groupFindings(findings, bp, removed, now);
  const key = createHash("sha256").update(groupsKey(groups)).digest("hex").slice(0, 32);
  return { groups, key, name: (biz?.name as string) ?? bp?.business.name ?? "This business", type: bp?.business.type };
}

/**
 * Writes the assessment of one business's current findings: the AI's when a model is set up,
 * otherwise (or if it doesn't answer) the built-in one. A business without findings has none.
 */
export async function assessBusiness(admin: SupabaseClient, businessId: string, opts: { useModel?: boolean } = {}): Promise<Assessment | null> {
  const { groups, key, name, type } = await integrityGroups(admin, businessId);
  const at = new Date().toISOString();
  let assessment: Assessment | null = null;
  if (groups.length) {
    if (opts.useModel !== false) {
      const { assessWithModel } = await import("./integrityAi");
      assessment = await assessWithModel({ name, type }, groups, at);
    }
    assessment ??= rulesAssessment(groups, at);
  }
  const { error } = await admin.from("integrity_checks").update({ assessment, assessment_key: key }).eq("business_id", businessId);
  if (error) throw new Error(`Could not save the assessment: ${error.message}`);
  return assessment;
}

/** After a check: (re)assess the businesses whose findings changed since their assessment, within the time left. */
export async function assessChanged(admin: SupabaseClient, opts: { deadline: number; businessIds?: string[] }) {
  const overview = await integrityOverview(admin);
  let assessed = 0;
  const failed: string[] = [];
  for (const row of overview) {
    if (opts.businessIds && !opts.businessIds.includes(row.businessId)) continue;
    if (row.findings === 0 && !row.assessment) continue;
    if (Date.now() > opts.deadline) break;
    try {
      const { key } = row.findings ? await integrityGroups(admin, row.businessId) : { key: null };
      if (row.findings === 0) {
        await admin.from("integrity_checks").update({ assessment: null, assessment_key: null }).eq("business_id", row.businessId);
        continue;
      }
      if (key === row.assessmentKey && row.assessment) continue;
      await assessBusiness(admin, row.businessId);
      assessed += 1;
    } catch (e) {
      failed.push(row.businessId);
      console.error("integrity assessment", row.businessId, e instanceof Error ? e.message : e);
    }
  }
  return { assessed, assessFailed: failed };
}
