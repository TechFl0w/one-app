import { isComputedField, type Blueprint, type Field, type Table } from "@/schema/blueprint";
import type { RecordRow } from "@/schema/records";
import { ENQUIRY_TABLE } from "@/engine/enquiries";

/**
 * Zapier, over our own small REST API (src/app/api/zapier). Pure: which tables Zapier can pick,
 * the fields it shows, a record as Zapier reads it (flat, choice labels), and what Zapier sends
 * turned back into field values. The Zapier app itself lives in integrations/zapier-app.
 *
 * Privacy: sensitive fields (alarm codes, health notes) never leave through Zapier, either way.
 */

/** Keys Zapier uses are ordinary business tokens named like this (Settings › Integrations › Zapier). */
export const ZAPIER_KEY_NAME = "Zapier";

/** Short names a Zap can use instead of a table id, so "New enquiry" works in every business. */
export const TABLE_ALIASES = ["@enquiries", "@bookings", "@clients", "@quotes", "@invoices"] as const;
export type TableAlias = (typeof TABLE_ALIASES)[number];

export function aliasTable(bp: Pick<Blueprint, "tables" | "scheduling" | "documents">, alias: TableAlias): string | undefined {
  switch (alias) {
    case "@enquiries":
      return bp.tables.some((t) => t.id === ENQUIRY_TABLE) ? ENQUIRY_TABLE : undefined;
    case "@bookings":
      return bp.scheduling?.bookings.table;
    case "@clients":
      return bp.scheduling?.clients.table ?? bp.tables.find((t) => /client|customer/i.test(t.label) && t.id !== ENQUIRY_TABLE)?.id;
    case "@quotes":
      return (bp.documents ?? []).find((d) => d.kind === "quote")?.table;
    case "@invoices":
      return (bp.documents ?? []).find((d) => d.kind === "invoice")?.table;
  }
}

export class ZapierInputError extends Error {}

/** A table id or alias → the table. Throws a message the person can act on. */
export function resolveTable(bp: Pick<Blueprint, "tables" | "scheduling" | "documents">, key: string | null | undefined): Table {
  if (!key) throw new ZapierInputError("Pick a table.");
  const id = (TABLE_ALIASES as readonly string[]).includes(key) ? aliasTable(bp, key as TableAlias) : key;
  const t = id ? bp.tables.find((x) => x.id === id) : undefined;
  if (!t) {
    const what = key.startsWith("@") ? key.slice(1) : "that table";
    throw new ZapierInputError(`This business has no ${what} in Tailor Waves yet.`);
  }
  return t;
}

/** Tables for Zapier's dropdown: the everyday ones first, then the rest by name. */
export function zapierTables(bp: Pick<Blueprint, "tables" | "scheduling" | "documents">): { id: string; label: string }[] {
  const first = TABLE_ALIASES.map((a) => aliasTable(bp, a)).filter((x): x is string => !!x);
  const rank = (id: string) => (first.includes(id) ? first.indexOf(id) : first.length);
  return [...bp.tables]
    .sort((a, b) => rank(a.id) - rank(b.id) || a.label.localeCompare(b.label))
    .map((t) => ({ id: t.id, label: t.label }));
}

/** Zapier's field description (https://platform.zapier.com, "inputFields" / "outputFields"). */
export interface ZapierField {
  key: string;
  label: string;
  type?: "string" | "text" | "number" | "boolean" | "datetime";
  required?: boolean;
  list?: boolean;
  helpText?: string;
  choices?: Record<string, string>;
}

const TYPE: Partial<Record<Field["type"], ZapierField["type"]>> = {
  long_text: "text",
  number: "number",
  money: "number",
  checkbox: "boolean",
  date: "datetime",
  datetime: "datetime",
};

const isChoice = (f: Field): f is Extract<Field, { type: "status" | "choice" }> => f.type === "status" || f.type === "choice";

/** Fields Zapier may write: stored, not private, not files (files need an upload; later). */
const writable = (f: Field) => !isComputedField(f) && !f.sensitive && f.type !== "file";

/** What a Zap fills in when it creates or updates a record of this table. */
export function inputFields(table: Table, tables: Pick<Table, "id" | "label">[], opts: { forUpdate?: boolean } = {}): ZapierField[] {
  return table.fields.filter(writable).map((f) => {
    const out: ZapierField = { key: f.id, label: f.label, type: TYPE[f.type] ?? "string" };
    if (f.required && !opts.forUpdate) out.required = true;
    if (isChoice(f)) {
      out.choices = Object.fromEntries(f.options.map((o) => [o.id, o.label]));
      if (f.multiple) out.list = true;
    }
    if (f.type === "link") {
      const to = tables.find((t) => t.id === f.to)?.label ?? "the linked table";
      out.helpText = `The Tailor Waves ID of a record in ${to} (use a Find step to look it up).`;
      if (f.multiple) out.list = true;
    }
    if (f.type === "money") out.helpText = "A plain number, like 49.50.";
    if (f.description && !out.helpText) out.helpText = f.description.slice(0, 200);
    return out;
  });
}

/** What a Zap can use from a record of this table (labels for Zapier's field picker). */
export function outputFields(table: Table): ZapierField[] {
  const base: ZapierField[] = [
    { key: "record_id", label: "Record ID" },
    { key: "created_at", label: "Created", type: "datetime" },
    { key: "updated_at", label: "Last changed", type: "datetime" },
  ];
  const own = table.fields
    .filter((f) => !f.sensitive)
    .flatMap((f): ZapierField[] => {
      const one: ZapierField = { key: f.id, label: f.label, type: TYPE[f.type] ?? (f.type === "formula" || f.type === "rollup" ? "number" : "string") };
      return f.type === "link" ? [{ ...one, label: `${f.label} (ID)` }, { key: `${f.id}__name`, label: f.label }] : [one];
    });
  return [...base, ...own];
}

const isFile = (v: unknown): v is { name: string } => !!v && typeof v === "object" && "name" in v && "path" in v;

/** One value as Zapier gets it: choice labels, file names, links as ids. */
function outValue(f: Field, v: unknown): unknown {
  if (v === null || v === undefined) return null;
  const one = (x: unknown): unknown => {
    if (isChoice(f)) return f.options.find((o) => o.id === x)?.label ?? x;
    if (isFile(x)) return x.name;
    if (f.type === "hours" && typeof x === "object") return JSON.stringify(x);
    return x;
  };
  return Array.isArray(v) ? v.map(one) : one(v);
}

/** The ids of linked records on these rows, to look their names up in one go. */
export function linkedIds(table: Table, rows: Pick<RecordRow, "data">[]): string[] {
  const ids = new Set<string>();
  for (const f of table.fields) {
    if (f.type !== "link") continue;
    for (const r of rows) {
      const v = r.data[f.id];
      for (const x of Array.isArray(v) ? v : [v]) if (typeof x === "string") ids.add(x);
    }
  }
  return [...ids];
}

/** The name a person knows a record by: its title field, else its first text. */
export function recordName(table: Table | undefined, data: Record<string, unknown>): string | null {
  if (!table) return null;
  const f = table.fields.find((x) => x.id === table.primaryField) ?? table.fields.find((x) => x.type === "text");
  const v = f ? data[f.id] : undefined;
  return typeof v === "string" && v.trim() ? v : v === undefined || v === null ? null : String(v);
}

/**
 * A record, flat, as a Zap step sees it. `id` is what Zapier uses to tell items apart: the record
 * for "new", the record at this moment for "changed" (so each change triggers once).
 */
export function zapierRecord(table: Table, row: RecordRow, opts: { names?: Map<string, string | null>; idMode?: "record" | "change" | { field: string } } = {}): Record<string, unknown> {
  const mode = opts.idMode ?? "record";
  const id = mode === "record" ? row.id : mode === "change" ? `${row.id}:${row.updatedAt}` : `${row.id}:${mode.field}:${String(row.data[mode.field] ?? "")}`;
  const out: Record<string, unknown> = { id, record_id: row.id, created_at: row.createdAt, updated_at: row.updatedAt };
  for (const f of table.fields) {
    if (f.sensitive) continue;
    out[f.id] = outValue(f, row.data[f.id]);
    if (f.type === "link") {
      const v = row.data[f.id];
      const names = (Array.isArray(v) ? v : v ? [v] : []).map((x) => (typeof x === "string" ? opts.names?.get(x) ?? null : null));
      out[`${f.id}__name`] = f.multiple ? names : (names[0] ?? null);
    }
  }
  return out;
}

const norm = (s: string) => s.trim().toLowerCase();

/**
 * What a Zap sent, as field values for createRecord / updateRecord. Keys may be field ids or
 * labels; choices may be option ids or labels. Zapier sends "" for a field left empty: that means
 * "leave it" (on update) and "not given" (on create), never "clear it".
 */
export function zapierInput(table: Table, body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ZapierInputError("Send the fields as a JSON object.");
  const out: Record<string, unknown> = {};
  const unknown: string[] = [];
  for (const [key, raw] of Object.entries(body as Record<string, unknown>)) {
    const f = table.fields.find((x) => x.id === key) ?? table.fields.find((x) => norm(x.label) === norm(key));
    if (!f) {
      unknown.push(key);
      continue;
    }
    if (!writable(f)) throw new ZapierInputError(`“${f.label}” can’t be set from Zapier.`);
    if (raw === "" || raw === undefined || raw === null || (Array.isArray(raw) && raw.length === 0)) continue;
    out[f.id] = inValue(f, raw);
  }
  if (unknown.length) throw new ZapierInputError(`${table.label} has no field called ${unknown.map((k) => `“${k}”`).join(", ")}.`);
  return out;
}

function inValue(f: Field, raw: unknown): unknown {
  const list = (v: unknown) => (Array.isArray(v) ? v : typeof v === "string" && v.includes(",") ? v.split(",").map((s) => s.trim()).filter(Boolean) : [v]);
  if (isChoice(f)) {
    const pick = (x: unknown) => {
      const s = String(x);
      const o = f.options.find((opt) => opt.id === s) ?? f.options.find((opt) => norm(opt.label) === norm(s));
      if (!o) throw new ZapierInputError(`“${s}” isn’t one of the choices for ${f.label} (${f.options.map((opt) => opt.label).join(", ")}).`);
      return o.id;
    };
    return f.multiple ? list(raw).map(pick) : pick(raw);
  }
  if (f.type === "link") return f.multiple ? list(raw).map(String) : String(raw);
  if (f.type === "number" || f.type === "money") {
    const n = typeof raw === "number" ? raw : Number(String(raw).replace(/[$,\s]/g, ""));
    if (!Number.isFinite(n)) throw new ZapierInputError(`${f.label} needs a number, not “${String(raw)}”.`);
    return n;
  }
  if (f.type === "checkbox") {
    if (typeof raw === "boolean") return raw;
    const s = norm(String(raw));
    if (["true", "yes", "1", "on"].includes(s)) return true;
    if (["false", "no", "0", "off"].includes(s)) return false;
    throw new ZapierInputError(`${f.label} needs yes or no, not “${String(raw)}”.`);
  }
  if (f.type === "date") {
    const s = String(raw);
    return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s;
  }
  if (f.type === "datetime") {
    const t = Date.parse(String(raw));
    return Number.isNaN(t) ? String(raw) : new Date(t).toISOString();
  }
  return typeof raw === "string" ? raw : String(raw);
}

/** Fields a "reaches a status" trigger can watch, with their options. */
export function statusFields(table: Table): { id: string; label: string; options: { id: string; label: string }[] }[] {
  return table.fields.filter((f): f is Extract<Field, { type: "status" | "choice" }> => isChoice(f) && !f.multiple && !f.sensitive).map((f) => ({ id: f.id, label: f.label, options: f.options.map((o) => ({ id: o.id, label: o.label })) }));
}
