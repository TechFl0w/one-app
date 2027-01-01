import type { Block, Blueprint, Field, Table } from "@/schema/blueprint";

/**
 * Scope: a board or calendar that mixes many places shows a switcher above it (All build sites ·
 * 14 Maple Crescent · 209 Oak Street), so the owner sees one build site, unit or project at a
 * time. It's worked out from the setup itself, for every app: the first thing the block's records
 * belong to that is more than a customer or a person (a site under its client, a unit under its
 * customer, a project with its tasks). `options.scope` on the block picks the link field instead,
 * or turns the switcher off with false; tables, lists and galleries get it only when it's set.
 *
 * The choice is kept per place list (a cookie per table, see SCOPE_COOKIE), so picking a build site
 * on the Projects board also narrows the Schedule, and the switcher on each shows the pick.
 */

type LinkField = Extract<Field, { type: "link" }>;

/** Blocks that get a switcher without being asked (the views that mix everything together). */
const AUTO = new Set(["board", "calendar"]);
/** Blocks that can have one when the setup asks (options.scope). */
const ALLOWED = new Set(["board", "calendar", "table", "list", "gallery"]);

/** Cookie that keeps the chosen record of a place list (tbl_sites → one build site). */
export const SCOPE_COOKIE_PREFIX = "tw_scope_";
export const scopeCookie = (tableId: string) => `${SCOPE_COOKIE_PREFIX}${tableId}`;

const singleLinks = (table: Table): LinkField[] => table.fields.filter((f): f is LinkField => f.type === "link" && !f.multiple && f.to !== table.id);

type ScopeBp = Pick<Blueprint, "tables" | "scheduling" | "documents">;

/** Customers, staff and services (and anyone with a phone or email): what a record is for or by, never the place it's at. */
function peopleTables(bp: ScopeBp): Set<string> {
  const out = new Set<string>();
  const linkTo = (tableId: string, fieldId: string) => {
    const f = bp.tables.find((t) => t.id === tableId)?.fields.find((x) => x.id === fieldId);
    if (f?.type === "link") out.add(f.to);
  };
  const sc = bp.scheduling;
  if (sc) {
    out.add(sc.practitioners.table);
    out.add(sc.services.table);
    linkTo(sc.bookings.table, sc.bookings.client);
  }
  for (const d of bp.documents ?? []) linkTo(d.table, d.customer);
  // Anyone you can phone or email is a person or a company: a client, the crew.
  for (const t of bp.tables) if (t.fields.some((f) => f.type === "phone" || f.type === "email")) out.add(t.id);
  return out;
}

/**
 * The link a table's records are best split by, if any: a place or thing they belong to, never a
 * customer, a person or a service. It scores when its records must belong to something themselves
 * (a site has its client: +2), when they add up this table's records (a site's "Jobs" count: +1)
 * and when every record here needs one (a task's project: +1). It takes 2 to count. Of those, one
 * that sits inside another is left out (a task's milestone, inside its project); then the highest
 * score wins, ties to the earlier field.
 */
export function autoScopeField(bp: ScopeBp, table: Table): LinkField | undefined {
  const skip = peopleTables(bp);
  const fits: { f: LinkField; target: Table; score: number }[] = [];
  for (const f of singleLinks(table)) {
    const target = bp.tables.find((t) => t.id === f.to);
    if (!target || skip.has(target.id)) continue;
    // Hours logged against a job don't split by job unless every entry has one.
    if (!f.required && target.fields.some((x) => x.type === "status")) continue;
    let score = 0;
    if (singleLinks(target).some((l) => l.required && l.to !== table.id)) score += 2;
    if (target.fields.some((x) => x.type === "rollup" && x.from === table.id && x.via === f.id)) score += 1;
    if (f.required) score += 1;
    if (score >= 2) fits.push({ f, target, score });
  }
  // The broadest wins: a milestone sits inside a project, a project's job at a build site.
  const broad = fits.filter((a) => !fits.some((b) => b !== a && singleLinks(a.target).some((l) => l.to === b.target.id)));
  let best: (typeof fits)[number] | undefined;
  for (const x of broad.length ? broad : fits) if (!best || x.score > best.score) best = x;
  return best?.f;
}

/** The link field a block's switcher uses, with the table it points at. */
export function scopeField(bp: ScopeBp, block: Pick<Block, "type" | "source" | "options">): { field: LinkField; target: Table } | undefined {
  if (!block.source || !ALLOWED.has(block.type)) return undefined;
  const table = bp.tables.find((t) => t.id === block.source!.table);
  if (!table) return undefined;
  // On a record page (a job's own quotes) the block is already about one thing.
  const fixed = block.source.filters ?? [];
  if (fixed.some((f) => f.value === "@record")) return undefined;
  const asked = block.options?.scope;
  if (asked === false) return undefined;
  const field =
    typeof asked === "string"
      ? singleLinks(table).find((f) => f.id === asked)
      : AUTO.has(block.type)
        ? autoScopeField(bp, table)
        : undefined;
  if (!field || fixed.some((f) => f.field === field.id)) return undefined;
  const target = bp.tables.find((t) => t.id === field.to);
  return target ? { field, target } : undefined;
}

/** On another table shown with the block (a calendar's extra layer): its own link to the same places. */
export function scopeFieldTo(table: Table, targetId: string): LinkField | undefined {
  return singleLinks(table).find((f) => f.to === targetId);
}

/** The chosen record for each place list, from the request's cookies. */
export function scopesFromCookies(all: { name: string; value: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of all) {
    if (!c.name.startsWith(SCOPE_COOKIE_PREFIX)) continue;
    const table = c.name.slice(SCOPE_COOKIE_PREFIX.length);
    const value = c.value.trim();
    if (/^[a-z0-9_]{1,64}$/i.test(table) && /^[A-Za-z0-9_-]{1,64}$/.test(value)) out[table] = value;
  }
  return out;
}

/** "Build sites" → "All build sites"; keeps a label that's already lowercase-friendly. */
export const allLabel = (target: Table) => `All ${target.label.toLowerCase()}`;

/**
 * A calendar's extra layers: other tables shown on the same days (a project's jobs beside project
 * start dates). options.also: [{ table, field, endField? }]. Unknown tables or fields are dropped.
 */
export interface CalendarLayer {
  table: Table;
  field: Field;
  endField?: Field;
}
export function calendarLayers(bp: Pick<Blueprint, "tables">, block: Pick<Block, "type" | "source" | "options">): CalendarLayer[] {
  if (block.type !== "calendar" || !Array.isArray(block.options?.also)) return [];
  const out: CalendarLayer[] = [];
  for (const raw of (block.options!.also as unknown[]).slice(0, 3)) {
    if (!raw || typeof raw !== "object") continue;
    const l = raw as { table?: unknown; field?: unknown; endField?: unknown };
    const table = bp.tables.find((t) => t.id === l.table && t.id !== block.source?.table);
    const field = table?.fields.find((f) => f.id === l.field && (f.type === "date" || f.type === "datetime"));
    if (!table || !field) continue;
    const endField = table.fields.find((f) => f.id === l.endField && (f.type === "date" || f.type === "datetime"));
    out.push({ table, field, ...(endField ? { endField } : {}) });
  }
  return out;
}
