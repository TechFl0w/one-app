import "server-only";
import { assertWritable } from "./billing";
import { componentsOn, restorePageOps, touchesPage } from "@/engine/pageHistory";
import { checkReferences } from "@/codegen/references";
import { restoreSiteOps, touchesSite } from "@/engine/siteDraft";
import { routeSiteChanges } from "@/engine/sitePreview";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Blueprint, emptyBlueprint } from "@/schema/blueprint";
import { BLUEPRINT_FORMAT, formatOf } from "@/schema/blueprintFormat";
import { changedFields, convertRecords, type RecordChange, type Unconvertible } from "@/engine/convert";
import { ChangeSet } from "@/schema/changeSet";
import { blueprintForStaff } from "@/engine/staffAccess";
import { applyChangeSet, ChangeSetError, previewChangeSet, undoChangeSet, type ChangeSetResult } from "@/engine/changeSet";

/**
 * Persistence for blueprints. All writes go through `applyChangeSet` (pure, validated) and then
 * `commit_blueprint_version` (atomic, version-checked, RLS-enforced). Callers pass a Supabase
 * client acting as the signed-in user, so a user can only touch businesses they belong to.
 */

export async function createBusiness(
  supabase: SupabaseClient,
  input: { name: string; type?: string; timezone?: string; blueprint?: Blueprint },
): Promise<string> {
  const business = {
    name: input.name,
    type: input.blueprint?.business.type ?? input.type ?? "other",
    timezone: input.blueprint?.business.timezone ?? input.timezone ?? "UTC",
  };
  const blueprint = input.blueprint ? Blueprint.parse({ ...input.blueprint, version: 1, business: { ...input.blueprint.business, name: input.name } }) : emptyBlueprint(business);
  const { data, error } = await supabase.rpc("create_business", {
    p_name: business.name,
    p_type: business.type,
    p_timezone: business.timezone,
    p_blueprint: blueprint,
  });
  if (error) throw new Error(`Could not create business: ${error.message}`);
  return data as string;
}

/** The live setup, whole: what changes are applied to (owners and admins; staff can't save setup). */
async function storedBlueprint(supabase: SupabaseClient, businessId: string): Promise<Blueprint> {
  const { data, error } = await supabase
    .from("current_blueprints")
    .select("json")
    .eq("business_id", businessId)
    .maybeSingle();
  if (error) throw new Error(`Could not load blueprint: ${error.message}`);
  if (!data) throw new ChangeSetError("not_found", "Business not found");
  return Blueprint.parse(data.json);
}

/**
 * The live setup as the caller may see it: staff get it without what's kept from them (hidden
 * tables' pages, hidden fields; src/engine/staffAccess.ts), so every screen, search and check
 * built on it leaves those out. Server code (service role) and owners/admins get it whole.
 */
export async function getCurrentBlueprint(supabase: SupabaseClient, businessId: string): Promise<Blueprint> {
  const roleOf = async () => {
    try {
      const r = await supabase.rpc("my_role", { bid: businessId });
      return r.error ? null : (r.data as string | null);
    } catch {
      return null;
    }
  };
  const [bp, role] = await Promise.all([storedBlueprint(supabase, businessId), roleOf()]);
  return role === "staff" ? blueprintForStaff(bp) : bp;
}

export async function previewChange(supabase: SupabaseClient, businessId: string, changeSet: unknown) {
  return previewChangeSet(await getCurrentBlueprint(supabase, businessId), changeSet);
}

/** Applies and stores a change set. Throws ChangeSetError (incl. `conflict` if someone else saved first). */
export async function commitChangeSet(
  supabase: SupabaseClient,
  businessId: string,
  changeSet: unknown,
  /** live: the owner's own rollback of the live website (Website › Versions), not a change to preview. */
  opts: { confirmed?: boolean; live?: boolean } = {},
): Promise<ChangeSetResult & { historyId: string; conversions: FieldConversions; drafted: boolean }> {
  const current = await storedBlueprint(supabase, businessId);
  // A published website changes only when the owner publishes: website changes go in its draft.
  const parsed = ChangeSet.parse(changeSet);
  const { changeSet: cs, drafted } = opts.live ? { changeSet: parsed, drafted: false } : routeSiteChanges(current, parsed);
  const result = applyChangeSet(current, cs, opts);
  const conv = await loadFieldConversions(supabase, businessId, current, result.blueprint);
  const historyId = await commit(supabase, businessId, current.version, result, cs, undefined, conv.changes);
  return { ...result, notes: conversionNotes(conv, result.blueprint), conversions: conv, historyId, drafted };
}

/** Undoes a history entry by applying its stored inverse to the current blueprint. */
export async function undoHistoryEntry(
  supabase: SupabaseClient,
  businessId: string,
  historyId: string,
  opts: { confirmed?: boolean } = {},
): Promise<ChangeSetResult & { historyId: string }> {
  const { data, error } = await supabase
    .from("blueprint_history")
    .select("inverse, summary, to_version")
    .eq("business_id", businessId)
    .eq("id", historyId)
    .maybeSingle();
  if (error) throw new Error(`Could not load history: ${error.message}`);
  if (!data) throw new ChangeSetError("not_found", "History entry not found");
  // The stored inverse speaks the blueprint format of its day; don't replay it on a newer one.
  const { data: made } = await supabase.from("blueprints").select("format:json->formatVersion").eq("business_id", businessId).eq("version", data.to_version).maybeSingle();
  if (formatOf({ formatVersion: made?.format }) !== BLUEPRINT_FORMAT) throw new ChangeSetError("invalid", "This change was made before an update to Tailor Waves and can’t be undone");
  const inverse = ChangeSet.safeParse(data.inverse);
  if (!inverse.success) throw new ChangeSetError("invalid", "This change cannot be undone");

  const current = await storedBlueprint(supabase, businessId);
  const result = undoChangeSet(current, inverse.data, opts);
  const cs = { ...inverse.data, baseVersion: current.version, source: "undo" as const };
  // Values the undone change converted are put back by the database (exactly, from its history);
  // anything changed since is converted like any other field change.
  const conv = await loadFieldConversions(supabase, businessId, current, result.blueprint);
  const newId = await commit(supabase, businessId, current.version, result, cs, historyId, conv.changes);
  return { ...result, historyId: newId };
}

async function commit(
  supabase: SupabaseClient,
  businessId: string,
  expectedVersion: number,
  result: ChangeSetResult,
  cs: ChangeSet,
  undoes?: string,
  recordChanges: RecordChange[] = [],
): Promise<string> {
  // UI edits, the assistant, undo and restores all come through here.
  await assertWritable(businessId);
  const { data, error } = await supabase.rpc("commit_blueprint_version", {
    p_business_id: businessId,
    p_expected_version: expectedVersion,
    p_blueprint: result.blueprint,
    p_source: cs.source,
    p_summary: cs.summary ?? result.ops.map((o) => o.description).join("; ").slice(0, 500),
    p_change_set: cs,
    p_inverse: result.inverse,
    p_undoes: undoes ?? null,
    p_record_changes: recordChanges.length ? recordChanges : null,
  });
  if (error) {
    if (error.code === "40001") throw new ChangeSetError("conflict", "Someone else changed this just now — reload and try again");
    const dup = /^unique(?:_not_yet)?:([^:]+):(.+)$/.exec(error.details ?? "");
    if (error.code === "23505" && dup) {
      const t = result.blueprint.tables.find((x) => x.id === dup[1]);
      const label = t?.fields.find((f) => f.id === dup[2])?.label ?? dup[2];
      throw new ChangeSetError("invalid", error.details?.startsWith("unique_not_yet")
        ? `“${label}” can’t be unique yet: some ${t?.label ?? "records"} share a ${label}. Fix those first.`
        : `Converting “${label}” would give two ${t?.label ?? "records"} the same value`);
    }
    throw new Error(`Could not save change: ${error.message}`);
  }
  return data as string;
}

const CONVERT_PAGE = 1000;
const CONVERT_MAX = 50_000;
export interface FieldConversions {
  changes: RecordChange[];
  problems: Unconvertible[];
}

/**
 * The stored values to convert because fields changed between `before` and `after` (launch plan
 * item 16). Read as the caller, so they only ever touch records they can see; the database applies
 * the changes with the setup change and keeps them for undo.
 */
export async function loadFieldConversions(supabase: SupabaseClient, businessId: string, before: Blueprint, after: Blueprint): Promise<FieldConversions> {
  const out: FieldConversions = { changes: [], problems: [] };
  for (const c of changedFields(before, after)) {
    for (let from = 0; ; from += CONVERT_PAGE) {
      const { data, error } = await supabase
        .from("records")
        .select(`id, v:data->${c.to.id}`)
        .eq("business_id", businessId)
        .eq("table_id", c.tableId)
        .not(`data->${c.to.id}`, "is", null)
        .order("id")
        .range(from, from + CONVERT_PAGE - 1);
      if (error) throw new Error(`Could not load records to convert: ${error.message}`);
      const rows = (data ?? []) as unknown as { id: string; v: unknown }[];
      const r = convertRecords(c, rows.map((x) => ({ id: x.id, data: { [c.to.id]: x.v } })), after.business.timezone);
      out.changes.push(...r.changes);
      out.problems.push(...r.problems);
      if (out.changes.length > CONVERT_MAX) throw new ChangeSetError("invalid", "Too many records to convert in one change — contact support to make this change");
      if (rows.length < CONVERT_PAGE) break;
    }
  }
  return out;
}

/** For the owner, before and after: what happens to their stored values. */
export function conversionNotes(conv: FieldConversions, bp: Blueprint): string[] {
  const label = (table: string, field: string) => {
    const t = bp.tables.find((x) => x.id === table);
    return `“${t?.fields.find((f) => f.id === field)?.label ?? field}” on ${t?.label ?? table}`;
  };
  const notes: string[] = [];
  const converted = conv.changes.length - conv.problems.length;
  if (converted > 0) notes.push(`Convert ${converted} stored value${converted === 1 ? "" : "s"} to the new type`);
  const byField = new Map<string, Unconvertible[]>();
  for (const p of conv.problems) byField.set(`${p.table}\u0000${p.field}`, [...(byField.get(`${p.table}\u0000${p.field}`) ?? []), p]);
  for (const [key, ps] of byField) {
    const [table, field] = key.split("\u0000");
    const examples = ps.slice(0, 3).map((p) => `“${String(typeof p.value === "object" ? JSON.stringify(p.value) : p.value).slice(0, 40)}”`).join(", ");
    notes.push(`${ps.length} value${ps.length === 1 ? "" : "s"} in ${label(table, field)} can’t be converted and will be cleared (${examples}${ps.length > 3 ? "…" : ""}); undo puts them back`);
  }
  return notes;
}

/** Earlier versions of one page, newest first (from the setup history). */
export async function pageVersions(supabase: SupabaseClient, businessId: string, pageId: string) {
  const current = await storedBlueprint(supabase, businessId);
  const { data, error } = await supabase
    .from("blueprint_history")
    .select("id, from_version, to_version, source, summary, change_set, created_at")
    .eq("business_id", businessId)
    .order("to_version", { ascending: false })
    .limit(300);
  if (error) throw new Error(`Could not load history: ${error.message}`);
  const screens = componentsOn(current.pages.find((p) => p.id === pageId));
  return (data ?? [])
    .filter((h) => touchesPage(((h.change_set as { ops?: unknown[] })?.ops ?? []) as unknown[], pageId, screens))
    .slice(0, 50)
    .map((h) => ({ id: h.id as string, version: h.to_version as number, before: h.from_version as number, source: h.source as string, summary: h.summary as string, at: h.created_at as string }));
}

/** Puts a page back the way it was in `version` (as a new, undoable change). */
export async function restorePage(supabase: SupabaseClient, businessId: string, pageId: string, version: number) {
  const current = await storedBlueprint(supabase, businessId);
  const { data, error } = await supabase.from("blueprints").select("json, created_at").eq("business_id", businessId).eq("version", version).maybeSingle();
  if (error) throw new Error(`Could not load that version: ${error.message}`);
  if (!data) throw new ChangeSetError("not_found", "That version is no longer available");
  const old = Blueprint.parse(data.json);
  const ops = restorePageOps(current, old, pageId);
  if (!ops.length) return null;
  // A screen from back then may use fields removed since; don't restore something that would break.
  for (const op of ops) {
    if (op.op !== "putComponent") continue;
    const missing = checkReferences(op.component.source, current);
    if (missing.length) throw new ChangeSetError("invalid", `That version of “${op.component.label}” uses things that have been removed since, so it can't come back as it was.`);
  }
  const label = old.pages.find((p) => p.id === pageId)?.label ?? "page";
  const when = new Date(data.created_at as string).toISOString().slice(0, 16).replace("T", " ");
  return commitChangeSet(supabase, businessId, { baseVersion: current.version, source: "ui", summary: `Restore “${label}” to the version of ${when}`, ops });
}

/** The setup as it was at `version`, or null when that version isn't kept. */
export async function blueprintAt(supabase: SupabaseClient, businessId: string, version: number): Promise<Blueprint | null> {
  const { data } = await supabase.from("blueprints").select("json").eq("business_id", businessId).eq("version", version).maybeSingle();
  const parsed = data ? Blueprint.safeParse(data.json) : null;
  return parsed?.success ? parsed.data : null;
}

/** Saved changes that changed the live website, newest first (for Website › Versions). */
export async function siteVersions(supabase: SupabaseClient, businessId: string) {
  const { data, error } = await supabase
    .from("blueprint_history")
    .select("id, from_version, to_version, source, summary, change_set, created_at")
    .eq("business_id", businessId)
    .order("to_version", { ascending: false })
    .limit(300);
  if (error) throw new Error(`Could not load history: ${error.message}`);
  return (data ?? [])
    .filter((h) => touchesSite(((h.change_set as { ops?: unknown[] })?.ops ?? []) as unknown[]))
    .slice(0, 30)
    .map((h) => ({ id: h.id as string, version: h.to_version as number, before: h.from_version as number, source: h.source as string, summary: h.summary as string, at: h.created_at as string }));
}

/** Puts the live website back the way it was in `version` (as a new, undoable change; a draft being worked on stays). */
export async function restoreSite(supabase: SupabaseClient, businessId: string, version: number) {
  const current = await storedBlueprint(supabase, businessId);
  const { data, error } = await supabase.from("blueprints").select("json, created_at").eq("business_id", businessId).eq("version", version).maybeSingle();
  if (error) throw new Error(`Could not load that version: ${error.message}`);
  if (!data) throw new ChangeSetError("not_found", "That version is no longer available");
  const old = Blueprint.parse(data.json);
  if (!old.site) throw new ChangeSetError("invalid", "The website didn't exist then");
  const ops = restoreSiteOps(current, old);
  if (!ops.length) return null;
  for (const op of ops) {
    if (op.op !== "putComponent") continue;
    const missing = checkReferences(op.component.source, current);
    if (missing.length) throw new ChangeSetError("invalid", `That version of “${op.component.label}” uses things that have been removed since, so it can't come back as it was.`);
  }
  const when = new Date(data.created_at as string).toISOString().slice(0, 16).replace("T", " ");
  return commitChangeSet(supabase, businessId, { baseVersion: current.version, source: "ui", summary: `Restore the website to the version of ${when}`, ops }, { live: true });
}

/**
 * One-off job after a format bump: stores each business's blueprint in the current format as a
 * new "system" version (no ops, so nothing to undo). Pass a service-role client. Returns how many
 * were upgraded; a business whose blueprint doesn't upgrade cleanly is reported, not changed.
 */
export async function upgradeStoredBlueprints(admin: SupabaseClient): Promise<{ upgraded: number; failed: { businessId: string; error: string }[] }> {
  if (BLUEPRINT_FORMAT === 1) return { upgraded: 0, failed: [] }; // absent means 1: nothing to do yet
  const { data, error } = await admin.from("current_blueprints").select("business_id, version, json").or(`json->>formatVersion.is.null,json->>formatVersion.neq.${BLUEPRINT_FORMAT}`);
  if (error) throw new Error(`Could not load blueprints: ${error.message}`);
  let upgraded = 0;
  const failed: { businessId: string; error: string }[] = [];
  for (const row of data ?? []) {
    if (formatOf(row.json) === BLUEPRINT_FORMAT) continue;
    const parsed = Blueprint.safeParse(row.json);
    if (!parsed.success) {
      failed.push({ businessId: row.business_id, error: parsed.error.issues[0]?.message ?? "invalid" });
      continue;
    }
    const next = { ...parsed.data, version: row.version + 1 };
    const cs = { baseVersion: row.version, source: "system" as const, summary: `Update to setup format ${BLUEPRINT_FORMAT}`, ops: [] };
    const { error: e } = await admin.rpc("commit_blueprint_version", {
      p_business_id: row.business_id,
      p_expected_version: row.version,
      p_blueprint: next,
      p_source: "system",
      p_summary: cs.summary,
      p_change_set: cs,
      p_inverse: { ...cs, baseVersion: row.version + 1 },
      p_undoes: null,
    });
    if (e) failed.push({ businessId: row.business_id, error: e.message });
    else upgraded += 1;
  }
  return { upgraded, failed };
}
