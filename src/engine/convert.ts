import { isComputedField, type Blueprint, type Field } from "@/schema/blueprint";
import { checkValue } from "./records";
import { startOfLocalDay, zonedParts } from "./dates";

/**
 * Converting stored values when a field changes (launch plan item 16). Pure: the server loads the
 * records, this works out each new value, and commit_blueprint_version applies them in the same
 * transaction as the setup change. A value that can't be converted is cleared and listed for the
 * owner; the history entry keeps the old value, so undo puts it back.
 */

export type Converted = { ok: true; value: unknown } | { ok: false; reason: string };
type Option = { id: string; label: string };

const optionsOf = (f: Field): Option[] | null => ("options" in f && Array.isArray(f.options) ? (f.options as Option[]) : null);
const isMultiple = (f: Field) => "multiple" in f && f.multiple === true;
const norm = (s: string) => s.trim().toLowerCase();

/** The old value as text an owner would recognise, or null when it has none (links, files…). */
function textOf(from: Field, v: unknown): string | null {
  if (typeof v === "string") {
    const opts = optionsOf(from);
    return opts ? (opts.find((o) => o.id === v)?.label ?? null) : v;
  }
  if (typeof v === "number" && Number.isFinite(v)) return from.type === "money" ? v.toFixed(2) : String(v);
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v) && optionsOf(from)) {
    const labels = v.map((x) => optionsOf(from)!.find((o) => o.id === x)?.label);
    return labels.every((l): l is string => !!l) ? labels.join(", ") : null;
  }
  return null;
}

function numberFrom(s: string): number | null {
  const t = s.trim().replace(/^[^\d\-.]+/, "").replace(/[\s,]/g, "").replace(/[^\d.]+$/, "");
  return /^-?\d*\.?\d+$/.test(t) ? Number(t) : null;
}

const YES = new Set(["yes", "y", "true", "1", "x", "✓", "done", "on"]);
const NO = new Set(["no", "n", "false", "0", "", "off"]);

function candidate(from: Field, to: Field, v: unknown, tz: string): unknown {
  // Same kind of value, different shape: one ↔ many.
  if (from.type === to.type && isMultiple(from) !== isMultiple(to)) {
    if (isMultiple(to)) return [v];
    return Array.isArray(v) && v.length <= 1 ? v[0] : undefined;
  }
  const text = textOf(from, v);
  switch (to.type) {
    case "text":
    case "long_text":
    case "phone":
    case "email":
      return text ?? undefined;
    case "number":
    case "money":
      if (typeof v === "number") return to.type === "money" ? Math.round(v * 100) / 100 : v;
      if (typeof v === "boolean") return undefined;
      return text === null ? undefined : (numberFrom(text) ?? undefined);
    case "checkbox":
      if (typeof v === "number") return v === 1 ? true : v === 0 ? false : undefined;
      if (text === null) return undefined;
      return YES.has(norm(text)) ? true : NO.has(norm(text)) ? false : undefined;
    case "status":
    case "choice": {
      const opts = to.options;
      const byLabel = (s: string) => opts.find((o) => norm(o.label) === norm(s))?.id ?? opts.find((o) => o.id === s)?.id;
      if (Array.isArray(v)) {
        const ids = v.map((x) => byLabel(textOf(from, x) ?? String(x)));
        if (ids.some((x) => !x)) return undefined;
        return isMultiple(to) ? ids : ids.length === 1 ? ids[0] : undefined;
      }
      if (text === null) return undefined;
      const parts = isMultiple(to) ? text.split(/\s*[,;]\s*/).filter(Boolean) : [text];
      const ids = parts.map(byLabel);
      if (ids.some((x) => !x)) return undefined;
      return isMultiple(to) ? ids : ids[0];
    }
    case "date":
      if (from.type === "datetime" && typeof v === "string") {
        const p = zonedParts(new Date(v), tz);
        return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
      }
      return text?.trim().slice(0, 10);
    case "datetime": {
      const day = typeof v === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim()) : null;
      if (day) return startOfLocalDay({ year: +day[1], month: +day[2], day: +day[3] }, tz).toISOString();
      return text ?? undefined;
    }
    default:
      return undefined;
  }
}

/** The value a record should hold after `from` became `to`. */
export function convertValue(from: Field, to: Field, v: unknown, tz = "UTC"): Converted {
  if (isComputedField(to)) return { ok: false, reason: `${to.label} is now worked out automatically` };
  if (from.type === "link" && to.type === "link" && from.to !== to.to) return { ok: false, reason: `${to.label} now links to a different table` };
  if (from.type !== to.type && (from.type === "link" || to.type === "link" || from.type === "person" || to.type === "person")) {
    return { ok: false, reason: `can’t turn a ${from.type} into a ${to.type}` };
  }
  // Stored the same way (text kinds, number kinds, same type): keep it if it's still valid.
  const family = (t: string) => (["text", "long_text", "phone", "email"].includes(t) ? "text" : ["number", "money"].includes(t) ? "number" : t);
  if (family(from.type) === family(to.type)) {
    const same = checkValue(to, v);
    if (same.ok) return { ok: true, value: same.value };
  }
  const c = candidate(from, to, v, tz);
  if (c === undefined || c === "") return { ok: false, reason: `“${textOf(from, v) ?? JSON.stringify(v)}” doesn’t fit ${to.label} (${to.type})` };
  const checked = checkValue(to, c);
  return checked.ok ? { ok: true, value: checked.value } : { ok: false, reason: `“${textOf(from, v) ?? String(c)}” ${checked.message}` };
}

/** Fields whose definition changed between two setups (same id, same table, different JSON). */
export function changedFields(before: Blueprint, after: Blueprint): { tableId: string; from: Field; to: Field }[] {
  const out: { tableId: string; from: Field; to: Field }[] = [];
  for (const t of after.tables) {
    const old = before.tables.find((x) => x.id === t.id);
    if (!old) continue;
    for (const f of t.fields) {
      const was = old.fields.find((x) => x.id === f.id);
      if (!was || JSON.stringify({ ...was, label: "" }) === JSON.stringify({ ...f, label: "" })) continue;
      out.push({ tableId: t.id, from: was, to: f });
    }
  }
  return out;
}

export interface RecordChange {
  id: string;
  table: string;
  field: string;
  before: unknown;
  /** Absent: the value is cleared. */
  after?: unknown;
}
export interface Unconvertible {
  recordId: string;
  table: string;
  field: string;
  value: unknown;
  reason: string;
}

/** The changes for one changed field over the records that have a value in it. */
export function convertRecords(change: { tableId: string; from: Field; to: Field }, records: { id: string; data: Record<string, unknown> }[], tz = "UTC") {
  const changes: RecordChange[] = [];
  const problems: Unconvertible[] = [];
  for (const r of records) {
    const v = r.data[change.to.id];
    if (v === undefined || v === null) continue;
    const c = convertValue(change.from, change.to, v, tz);
    const base = { id: r.id, table: change.tableId, field: change.to.id, before: v };
    if (c.ok) {
      if (JSON.stringify(c.value) !== JSON.stringify(v)) changes.push({ ...base, after: c.value });
    } else {
      changes.push(base);
      if (!isComputedField(change.to)) problems.push({ recordId: r.id, table: change.tableId, field: change.to.id, value: v, reason: c.reason });
    }
  }
  return { changes, problems };
}
