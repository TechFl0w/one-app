import { isComputedField, type Blueprint, type DocumentDef, type Field, type Table } from "@/schema/blueprint";

/**
 * The quote / invoice editor (components/documents/DocumentEditor): which of the document's fields
 * the owner fills in, where ready-made lines come from (a price list, rates, services, products),
 * and the totals while they type. Pure, so it is tested without a browser.
 */

export interface DraftLine {
  /** The saved line's id; missing for a new one. */
  id?: string;
  description: string;
  qty: number;
  price: number;
  unit?: string;
  /** Link to the rate / item it came from, when the line table has one. */
  rate?: string;
  group?: string;
}

export interface CatalogItem {
  key: string;
  label: string;
  price: number;
  /** Where it comes from ("Rates", "Services", "Used before"). */
  source: string;
  unit?: string;
  rate?: string;
  group?: string;
}

/** A document's lines can be edited here: it has a lines table with a quantity and a price. */
export const editableDocument = (bp: Blueprint, tableId: string): DocumentDef | undefined => {
  const def = (bp.documents ?? []).find((d) => d.table === tableId);
  return def?.lines.qty && def.lines.price && bp.tables.some((t) => t.id === def.lines.table) ? def : undefined;
};

/** Fields the system fills or follows on its own (number, sent/accepted dates, totals, status). */
export function systemFields(def: DocumentDef): Set<string> {
  return new Set(
    [def.number, def.sent, def.issued, def.accept?.acceptedOn, def.accept?.acceptedBy, def.accept?.declinedOn, def.terms, ...Object.values(def.totals), def.from?.link].filter((x): x is string => !!x),
  );
}

/**
 * What the owner fills in at the top: title, customer, the other records it belongs to (job,
 * site), the valid-until / due date, tax rate and the scope / notes. Never the number, the dates
 * the client's answer sets, totals or statuses.
 */
export function headerFields(bp: Blueprint, def: DocumentDef): Field[] {
  const t = bp.tables.find((x) => x.id === def.table);
  if (!t) return [];
  const skip = systemFields(def);
  const order = [def.title, def.customer].filter(Boolean) as string[];
  const keep = t.fields.filter((f) => {
    if (skip.has(f.id)) return false;
    if (isComputedField(f)) return false;
    return f.id === def.title || f.id === def.customer || f.id === def.due || f.id === def.taxRate || f.id === def.intro || f.type === "link";
  });
  return [...order.map((id) => keep.find((f) => f.id === id)).filter((f): f is Field => !!f), ...keep.filter((f) => !order.includes(f.id))];
}

const isMoney = (f: Field) => f.type === "money";
const primaryOf = (t: Table) => t.fields.find((f) => f.id === t.primaryField);

/**
 * Tables to pick ready-made lines from: the rate a line can link to (its price fills in), and any
 * other list with a name and a price (services, products, a price list, parts).
 */
export function catalogTables(bp: Blueprint, def: DocumentDef): { table: string; label: string; name: string; price: string; viaRate?: string; group?: string }[] {
  const lines = bp.tables.find((t) => t.id === def.lines.table);
  const own = new Set([def.table, def.lines.table, ...(bp.documents ?? []).flatMap((d) => [d.table, d.lines.table, d.pay?.table ?? ""])]);
  const out: ReturnType<typeof catalogTables> = [];
  for (const f of lines?.fields ?? []) {
    if (f.type !== "link" || !f.to) continue;
    const filled = lines!.fields.find((x) => "fill" in x && x.fill?.from === f.id && x.id === def.lines.price);
    const t = bp.tables.find((x) => x.id === f.to);
    const name = t && primaryOf(t);
    if (filled && t && name && "fill" in filled && filled.fill) out.push({ table: t.id, label: t.label, name: name.id, price: filled.fill.field, viaRate: f.id, group: "Labour" });
  }
  for (const t of bp.tables) {
    if (own.has(t.id) || out.some((o) => o.table === t.id)) continue;
    const name = primaryOf(t);
    const price = t.fields.find((f) => isMoney(f) && /price|rate|fee|cost/i.test(`${f.id} ${f.label}`) && !/pay rate|wage/i.test(f.label));
    if (name && name.type === "text" && price) out.push({ table: t.id, label: t.label, name: name.id, price: price.id });
  }
  return out;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function draftTotals(lines: DraftLine[], taxRate: number | null | undefined) {
  const subtotal = round2(lines.reduce((s, l) => s + round2((Number(l.qty) || 0) * (Number(l.price) || 0)), 0));
  const tax = round2((subtotal * (Number(taxRate) || 0)) / 100);
  return { subtotal, tax, total: round2(subtotal + tax) };
}

/** A line worth saving: it says what it is. */
export const keepLine = (l: DraftLine) => l.description.trim().length > 0;

/** Lines that were used before, newest first, one per description, as ready-made items. */
export function usedBefore(rows: { description: unknown; price: unknown; unit?: unknown; createdAt: string }[]): CatalogItem[] {
  const seen = new Map<string, CatalogItem>();
  for (const r of [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const d = typeof r.description === "string" ? r.description.trim() : "";
    const p = Number(r.price);
    if (!d || !Number.isFinite(p) || p < 0) continue;
    const k = d.toLowerCase();
    if (!seen.has(k)) seen.set(k, { key: `used:${k}`, label: d, price: p, source: "Used before", unit: typeof r.unit === "string" ? r.unit : undefined });
  }
  return [...seen.values()].slice(0, 60);
}

/** What changed between the saved lines and the edited ones. */
export function lineChanges(before: DraftLine[], after: DraftLine[]) {
  const kept = after.filter(keepLine);
  const add = kept.filter((l) => !l.id);
  const remove = before.filter((b) => b.id && !kept.some((l) => l.id === b.id)).map((b) => b.id!);
  const update = kept.filter((l) => {
    if (!l.id) return false;
    const b = before.find((x) => x.id === l.id);
    return !!b && (b.description !== l.description.trim() || Number(b.qty) !== Number(l.qty) || Number(b.price) !== Number(l.price) || (b.unit ?? "") !== (l.unit ?? ""));
  });
  const amounts = remove.length > 0 || update.some((l) => { const b = before.find((x) => x.id === l.id)!; return Number(b.qty) !== Number(l.qty) || Number(b.price) !== Number(l.price); });
  return { add, remove, update, amounts };
}
