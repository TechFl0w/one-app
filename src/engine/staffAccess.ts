import { isComputedField, type Blueprint, type Block, type DocumentDef, type Field, type Table } from "@/schema/blueprint";

/**
 * What staff can see and change (owners and admins always see everything). Set per table and per
 * field in the setup, so it applies everywhere at once: pages, record pages, search, exports,
 * generated screens and the API. The database enforces the stored part (src/db/staffAccess.dbtest.ts):
 * - a table's `staffAccess`: edit (default), view (read only), own (only records they added), hidden;
 * - a field's `staffHidden`: its values never reach staff (pay rates, costs, margins).
 * Computed fields that are worked out from something hidden are hidden too, since staff would
 * otherwise see a wrong number (or work the hidden value back out).
 */

export const STAFF_ACCESS = ["edit", "view", "own", "hidden"] as const;
export type StaffAccess = (typeof STAFF_ACCESS)[number];

export const STAFF_ACCESS_LABEL: Record<StaffAccess, string> = {
  edit: "See and change",
  view: "See only",
  own: "Only their own",
  hidden: "Hidden",
};

export const STAFF_ACCESS_HINT: Record<StaffAccess, string> = {
  edit: "Staff see every record and can add and change them.",
  view: "Staff see every record but can't add or change any.",
  own: "Staff see and change only the records they added themselves.",
  hidden: "Staff don't see this at all.",
};

export const tableStaffAccess = (t: Pick<Table, "staffAccess">): StaffAccess => t.staffAccess ?? "edit";

/** Staff may add records to the table (and change the ones they can see). */
export const staffCanWrite = (a: StaffAccess) => a === "edit" || a === "own";

const FIELD_REF = /fld_[a-z0-9_]{1,60}/g;

/** Field ids a computed field reads on its own record (formula, derived status, a rollup's link). */
function sameTableRefs(f: Field): string[] {
  if (f.type === "formula") return f.expression.match(FIELD_REF) ?? [];
  if (f.type === "rollup") return f.from ? [] : [f.via];
  if ("derive" in f && f.derive) return f.derive.rules.flatMap((r) => r.when.map((w) => w.field));
  return [];
}

/**
 * The fields staff can't see, per table: the ones marked hidden, links into hidden tables, and
 * computed fields that depend on any of those (worked out until nothing changes). The table's
 * main field (its name) always shows, or staff couldn't tell records apart.
 */
export function staffHiddenFields(bp: Blueprint): Map<string, Set<string>> {
  const tables = new Map(bp.tables.map((t) => [t.id, t]));
  const hiddenTable = (id: string | undefined) => !id || !tables.has(id) || tableStaffAccess(tables.get(id)!) === "hidden";
  // Staff see only their own records there, so a total over that table would be wrong for them.
  const partTable = (id: string | undefined) => hiddenTable(id) || tableStaffAccess(tables.get(id!)!) === "own";
  const out = new Map<string, Set<string>>(bp.tables.map((t) => [t.id, new Set<string>()]));
  const isHidden = (table: string, field: string) => out.get(table)?.has(field) ?? true;
  for (const t of bp.tables) {
    for (const f of t.fields) {
      if (f.id === t.primaryField) continue;
      if (f.staffHidden || (f.type === "link" && hiddenTable(f.to))) out.get(t.id)!.add(f.id);
    }
  }
  for (let changed = true; changed; ) {
    changed = false;
    for (const t of bp.tables) {
      const set = out.get(t.id)!;
      for (const f of t.fields) {
        if (set.has(f.id) || !isComputedField(f)) continue;
        let hide = sameTableRefs(f).some((id) => set.has(id));
        if (!hide && f.type === "rollup") {
          if (f.from) hide = partTable(f.from) || isHidden(f.from, f.via) || isHidden(f.from, f.field) || (f.where ?? []).some((w) => isHidden(f.from!, w.field));
          else {
            const via = t.fields.find((x) => x.id === f.via);
            const to = via?.type === "link" ? via.to : undefined;
            hide = partTable(to) || isHidden(to!, f.field) || (f.where ?? []).some((w) => isHidden(to!, w.field));
          }
        }
        if (hide) {
          set.add(f.id);
          changed = true;
        }
      }
    }
  }
  return out;
}

/**
 * The stored fields whose values the database keeps from staff (computed fields are never
 * stored, so they're left out). Mirrors public.table_access_from (parity test in staffAccess.dbtest.ts).
 */
export function storedStaffHidden(bp: Blueprint): Map<string, string[]> {
  const tables = new Map(bp.tables.map((t) => [t.id, t]));
  return new Map(
    bp.tables.map((t) => [
      t.id,
      t.fields
        .filter((f) => !isComputedField(f) && f.id !== t.primaryField && (f.staffHidden || (f.type === "link" && (!tables.has(f.to) || tableStaffAccess(tables.get(f.to)!) === "hidden"))))
        .map((f) => f.id)
        .sort(),
    ]),
  );
}

const sourceTable = (b: Block) => b.source?.table ?? (typeof b.options?.table === "string" ? b.options.table : undefined);

/** A block as staff see it, or null when it only shows hidden things. */
function blockForStaff(b: Block, hiddenTables: Set<string>, hidden: Map<string, Set<string>>): Block | null {
  // The change history is for owners and admins (it would show changes to hidden details), so staff
  // would only ever see an empty box.
  if (b.type === "activity") return null;
  const table = sourceTable(b);
  if (table && hiddenTables.has(table)) return null;
  const src = b.source;
  if (!src) return b;
  const gone = hidden.get(src.table) ?? new Set<string>();
  if (src.field && gone.has(src.field)) return null; // a sum or chart of something hidden
  const source = {
    ...src,
    ...(src.filters ? { filters: src.filters.filter((f) => !gone.has(f.field)) } : {}),
    ...(src.sort ? { sort: src.sort.filter((s) => !gone.has(s.field)) } : {}),
  };
  if (src.groupBy && gone.has(src.groupBy)) delete source.groupBy;
  return { ...b, source };
}

/**
 * The setup as a staff member gets it: hidden fields left out of their tables, and pages, record
 * pages and blocks of hidden tables gone. Tables themselves stay (bookings and documents refer to
 * them); the database returns none of their records to staff.
 */
export function blueprintForStaff(bp: Blueprint): Blueprint {
  const hidden = staffHiddenFields(bp);
  const hiddenTables = new Set(bp.tables.filter((t) => tableStaffAccess(t) === "hidden").map((t) => t.id));
  const tables = bp.tables.map((t) => {
    const gone = hidden.get(t.id)!;
    return gone.size ? { ...t, fields: t.fields.filter((f) => !gone.has(f.id)) } : t;
  });
  const keep = (blocks: Block[]) => blocks.map((b) => blockForStaff(b, hiddenTables, hidden)).filter((b): b is Block => !!b);
  const pages = bp.pages.map((p) => {
    if (p.recordOf && hiddenTables.has(p.recordOf)) return { ...p, hidden: true };
    const blocks = keep(p.layout.blocks);
    // A page that showed only hidden tables has nothing left for staff.
    const hadData = p.layout.blocks.some((b) => sourceTable(b));
    const hasData = blocks.some((b) => sourceTable(b) || b.type === "custom" || b.type === "notes" || b.type === "buttons");
    const overrides = p.layoutOverrides
      ? Object.fromEntries(Object.entries(p.layoutOverrides).map(([k, v]) => [k, { blocks: keep(v!.blocks) }]))
      : undefined;
    return { ...p, ...(hadData && !hasData ? { hidden: true } : {}), layout: { ...p.layout, blocks }, ...(overrides ? { layoutOverrides: overrides } : {}) };
  });
  return { ...bp, tables, pages };
}

const MONEYISH = /\b(pay|payroll|paycheques?|paychecks?|wages?|salary|salaries|cost|costs|expenses?|bookkeeping|books|ledger|transactions?|margins?|profit|commissions?|bank|payouts?|reimburse\w*)\b/i;

/**
 * What we'd keep from staff in a typical small business: pay, payroll, expenses and books tables,
 * and pay rates, costs and margins. Shown as suggestions; the owner decides.
 */
/** Whole tables of money matters (a payments list is the money coming in, so it's suggested too). */
const MONEY_TABLE = /\b(payments?|refunds?|deposits?)\b/i;

export function suggestedStaffHiding(bp: Blueprint): { tables: string[]; fields: { table: string; field: string }[] } {
  const tables = bp.tables.filter((t) => tableStaffAccess(t) !== "hidden" && (MONEYISH.test(t.label) || MONEY_TABLE.test(t.label))).map((t) => t.id);
  const fields: { table: string; field: string }[] = [];
  for (const t of bp.tables) {
    if (tables.includes(t.id)) continue;
    for (const f of t.fields) {
      if (f.id === t.primaryField || isComputedField(f)) continue;
      if ((f.type === "money" || f.type === "number") && MONEYISH.test(f.label)) fields.push({ table: t.id, field: f.id });
    }
  }
  return { tables, fields };
}

export interface StaffAccessField {
  id: string;
  label: string;
  /** Marked hidden by the owner. */
  hidden: boolean;
  /** Hidden because it's worked out from (or links to) something hidden; follows by itself. */
  follows: boolean;
}

export interface StaffAccessTable {
  id: string;
  label: string;
  access: StaffAccess;
  /** Fields the owner can hide (not the table's name, not computed fields). */
  fields: StaffAccessField[];
  /** Computed or linked fields hidden because of what they come from. */
  alsoHidden: string[];
}

export interface StaffAccessSummary {
  tables: StaffAccessTable[];
  /** Suggestions not yet applied. */
  suggested: { tables: { id: string; label: string }[]; fields: { table: string; tableLabel: string; field: string; label: string }[] };
}

/** Settings › Team › What staff can see: every table, what staff can do with it, and what's kept from them. */
export function staffAccessSummary(bp: Blueprint): StaffAccessSummary {
  const hidden = staffHiddenFields(bp);
  const tables = bp.tables.map((t) => {
    const gone = hidden.get(t.id)!;
    const editable = t.fields.filter((f) => f.id !== t.primaryField && !isComputedField(f) && f.type !== "link");
    return {
      id: t.id,
      label: t.label,
      access: tableStaffAccess(t),
      fields: editable.map((f) => ({ id: f.id, label: f.label, hidden: !!f.staffHidden, follows: !f.staffHidden && gone.has(f.id) })),
      alsoHidden: t.fields.filter((f) => gone.has(f.id) && !editable.some((e) => e.id === f.id)).map((f) => f.label),
    };
  });
  const s = suggestedStaffHiding(bp);
  const byId = new Map(bp.tables.map((t) => [t.id, t]));
  return {
    tables,
    suggested: {
      tables: s.tables.filter((id) => tableStaffAccess(byId.get(id)!) !== "hidden").map((id) => ({ id, label: byId.get(id)!.label })),
      fields: s.fields
        .filter((x) => !byId.get(x.table)!.fields.find((f) => f.id === x.field)?.staffHidden && tableStaffAccess(byId.get(x.table)!) !== "hidden")
        .map((x) => ({ table: x.table, tableLabel: byId.get(x.table)!.label, field: x.field, label: byId.get(x.table)!.fields.find((f) => f.id === x.field)!.label })),
    },
  };
}

/**
 * True when a quote or invoice, as the client sees it, shows something kept from the people whose
 * setup this is. Pass a staff member's setup (blueprintForStaff): a detail the document uses that
 * isn't in it, or lines or a client staff can only partly see, means the client's link would show
 * them more than they may see. Staff can still send the document (the email goes to the client);
 * only owners and admins open or copy its link.
 */
export function documentKeepsFromStaff(bp: Blueprint, def: DocumentDef): boolean {
  const table = bp.tables.find((t) => t.id === def.table);
  const lines = bp.tables.find((t) => t.id === def.lines.table);
  if (!table || !lines) return true;
  const has = (t: Table, id: string | undefined) => !id || t.fields.some((f) => f.id === id);
  const own = [def.customer, def.number, def.title, def.intro, def.terms, def.issued, def.due, def.sent, def.taxRate, ...(def.show ?? []), ...Object.values(def.totals), ...(def.accept ? Object.values(def.accept) : [])];
  if (!own.every((id) => has(table, id))) return true;
  const l = def.lines;
  if (![l.via, l.description, l.qty, l.unit, l.price, l.total, l.group].every((id) => has(lines, id))) return true;
  if (tableStaffAccess(lines) === "hidden" || tableStaffAccess(lines) === "own") return true;
  const link = table.fields.find((f) => f.id === def.customer);
  const customer = link?.type === "link" ? bp.tables.find((t) => t.id === link.to) : undefined;
  return !customer || tableStaffAccess(customer) === "hidden" || tableStaffAccess(customer) === "own";
}
