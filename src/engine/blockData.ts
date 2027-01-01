import { documentKeepsFromStaff } from "./staffAccess";
import { calendarPeriod, calendarState, daysFrom, type CalendarView } from "./calendarView";
import { DataSource, isComputedField, type Block, type Blueprint, type Field, type Table } from "@/schema/blueprint";
import type { RecordFilter, RecordQuery, RecordRow } from "@/schema/records";
import { loadAllVia, queryWithComputed } from "./computed";
import { RECORD_TOKEN } from "./recordPage";
import { buildAggregate, buildRecordQuery, RecordError, type QueryContext } from "./records";
import type { RecordStore } from "./store";
import type { AuditRow } from "./auditText";
import { documentFor, loadDocument, type DocView } from "./documents";
import { isoDate, localToday, type LocalDate } from "./dates";
import { narrowings } from "./hierarchy";
import { clockRows, clockSpec, type ClockRow } from "./timeClock";
import { columnKey, inBoardOrder } from "./boardOrder";
import { calendarLayers } from "./scope";

/** Loads what a block needs to render. Pure apart from the store, so the demo and tests can use it. */

/** id → display label for linked records. */
export type LinkLabels = Record<string, string>;

export type BlockData =
  | { kind: "records"; table: Table; records: RecordRow[]; total: number; labels: LinkLabels; groups?: Group[]; layers?: LayerData[] }
  | { kind: "number"; table: Table; value: number | null; field?: Field }
  | { kind: "form"; table: Table; fields: Field[]; choices: Record<string, { id: string; label: string; parent?: string }[]>; narrow?: Record<string, string> }
  | { kind: "details"; table: Table; record: RecordRow; labels: LinkLabels }
  | { kind: "header"; stats: { label: string; value: number | null; field?: Field; tone?: string }[] }
  | { kind: "activity"; rows: AuditRow[] }
  | { kind: "document"; view: DocView; invoice?: { table: string; id: string } | null; canInvoice: boolean; /** The client's link shows details kept from staff (see documentKeepsFromStaff). */ linkKept: boolean }
  | { kind: "clock"; table: Table; rows: ClockRow[]; jobs: { id: string; label: string }[]; fields: { person: string; start: string; end: string; job?: string }; jobLabel?: string; peopleLabel: string }
  | { kind: "static" }
  | { kind: "unsupported" }
  | { kind: "error"; message: string };

/** A calendar's extra layer (options.also): another table's records on the same days. */
export interface LayerData {
  table: Table;
  records: RecordRow[];
  labels: LinkLabels;
  field: string;
  endField?: string;
}

/** Columns of a board / calendar. `id: null` collects records without a value. */
export interface Group {
  id: string | null;
  label: string;
  color?: string;
}

export const DEFAULT_LIMITS = { table: 50, list: 20, gallery: 60, board: 200, calendar: 500 } as const;

/** Display label of a record: its primary field, else the first text field, else a short id. */
export function recordLabel(table: Table, record: RecordRow, labels: LinkLabels = {}): string {
  const field =
    table.fields.find((f) => f.id === table.primaryField) ?? table.fields.find((f) => f.type === "text");
  const v = field ? record.data[field.id] : undefined;
  if (field?.type === "link" && typeof v === "string") return labels[v] ?? "—";
  if (v === undefined || v === null || v === "") return `#${record.id.slice(0, 6)}`;
  // A choice or status as the title (a farm job's "Seeding") reads as its label, not its id.
  if ((field?.type === "choice" || field?.type === "status") && typeof v === "string") return field.options.find((o) => o.id === v)?.label ?? v;
  return String(v);
}

/** Resolves labels for every link field value in `records`. */
async function linkLabels(blueprint: Blueprint, raw: Table, records: RecordRow[], store: RecordStore): Promise<LinkLabels> {
  // Rollups of a link (a bay's current car) show as that link, so they need labels too.
  const table = displayTable(blueprint, raw);
  const byTable = new Map<string, Set<string>>();
  for (const f of table.fields) {
    if (f.type !== "link") continue;
    for (const r of records) {
      const v = r.data[f.id];
      const ids = Array.isArray(v) ? v : typeof v === "string" ? [v] : [];
      const set = byTable.get(f.to) ?? new Set<string>();
      ids.forEach((id) => set.add(String(id)));
      byTable.set(f.to, set);
    }
  }
  const labels: LinkLabels = {};
  await Promise.all(
    [...byTable].map(async ([tableId, ids]) => {
      const target = blueprint.tables.find((t) => t.id === tableId);
      if (!target || !ids.size) return;
      for (const r of await store.getMany(tableId, [...ids])) labels[r.id] = recordLabel(target, r);
    }),
  );
  return labels;
}

const isGroupable = (f: Field) => f.type === "status" || ((f.type === "choice" || f.type === "link") && !f.multiple);

/** The field a board/calendar groups by: source.groupBy, else (boards) the first status field. */
export function groupField(table: Table, block: Block): Field | undefined {
  const explicit = table.fields.find((f) => f.id === block.source?.groupBy);
  if (explicit) return isGroupable(explicit) ? explicit : undefined;
  return block.type === "board" ? table.fields.find((f) => f.type === "status") : undefined;
}

/** The date field a calendar uses: source.field, else the first datetime field. */
export function calendarField(table: Table, block: Block): Field | undefined {
  const explicit = table.fields.find((f) => f.id === block.source?.field);
  if (explicit) return explicit.type === "datetime" || explicit.type === "date" ? explicit : undefined;
  return table.fields.find((f) => f.type === "datetime") ?? table.fields.find((f) => f.type === "date");
}

async function groupsFor(blueprint: Blueprint, field: Field, store: RecordStore, ctx: QueryContext): Promise<Group[]> {
  if (field.type === "status" || field.type === "choice") {
    return field.options.map((o) => ({ id: o.id, label: o.label, color: o.color }));
  }
  if (field.type === "link") {
    const target = blueprint.tables.find((t) => t.id === field.to);
    if (!target) return [];
    const { records } = await store.query(buildRecordQuery(blueprint, { table: target.id, limit: 50 }, ctx));
    return records.map((r) => ({ id: r.id, label: recordLabel(target, r) })).sort((a, b) => a.label.localeCompare(b.label));
  }
  return [];
}

/** Fields a form edits: options.fields (in that order) or all, minus ones simple forms can't set. */
export function formFieldsFor(table: Table, wanted?: unknown): Field[] {
  const ids = Array.isArray(wanted) && wanted.every(isStr) ? (wanted as string[]) : undefined;
  const fields = ids ? ids.map((id) => table.fields.find((f) => f.id === id)).filter((f): f is Field => !!f) : table.fields;
  return fields.filter((f) => !isComputedField(f) && !["file", "person", "hours"].includes(f.type));
}

const opt = <T>(v: unknown, guard: (x: unknown) => x is T): T | undefined => (guard(v) ? v : undefined);
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isStr = (x: unknown): x is string => typeof x === "string";

/** Records for a block; filters and sorts on computed fields (derived statuses, rollups) work too. */
function queryBlock(blueprint: Blueprint, store: RecordStore, query: RecordQuery, ctx: QueryContext) {
  return queryWithComputed(blueprint, query, (q) => store.query(buildRecordQuery(blueprint, q, ctx)), loadAllVia(store, blueprint), ctx.now);
}

const computedIn = (table: Table, ids: (string | undefined)[]) => ids.some((id) => { const f = table.fields.find((x) => x.id === id); return !!f && isComputedField(f); });

/** A count / sum / … over a data source; computed fields are counted after computing. */
export async function aggregateOf(blueprint: Blueprint, store: RecordStore, src: DataSource, ctx: QueryContext): Promise<number | null> {
  const table = blueprint.tables.find((t) => t.id === src.table);
  if (!table) return null;
  if (computedIn(table, [src.field, ...(src.filters ?? []).map((f) => f.field)])) {
    const records: RecordRow[] = [];
    for (let offset = 0; offset < 5000; offset += 500) {
      const page = await queryBlock(blueprint, store, { table: table.id, filters: src.filters ?? [], limit: 500, offset }, ctx);
      records.push(...page.records);
      if (page.records.length < 500) break;
    }
    const agg = src.agg ?? "count";
    const nums = records.map((r) => Number(r.data[src.field ?? ""])).filter((n) => Number.isFinite(n));
    return agg === "count" ? records.length : !nums.length ? null : agg === "sum" ? nums.reduce((a, b) => a + b, 0) : agg === "avg" ? nums.reduce((a, b) => a + b, 0) / nums.length : agg === "min" ? Math.min(...nums) : Math.max(...nums);
  }
  return store.aggregate(buildAggregate(blueprint, src, ctx));
}

/** A header's live line: options.stats = [{ table, filters?, agg?, field?, label, tone? }]. */
async function headerStats(blueprint: Blueprint, store: RecordStore, stats: unknown, ctx: QueryContext) {
  if (!Array.isArray(stats)) return [];
  type Stat = { label: string; value: number | null; field?: Field; tone?: string };
  // The figures load side by side (one wait, not one per figure); their order stays as set.
  const out = await Promise.all(
    stats.slice(0, 6).map(async (raw): Promise<Stat | null> => {
      const s = raw as Record<string, unknown>;
      const src = DataSource.safeParse({ table: s.table, filters: s.filters, agg: s.agg, field: s.field });
      if (!src.success || typeof s.label !== "string") return null;
      try {
        const value = await aggregateOf(blueprint, store, src.data, ctx);
        const table = blueprint.tables.find((t) => t.id === src.data.table);
        return { label: s.label.slice(0, 60), value, field: table?.fields.find((f) => f.id === src.data.field), tone: typeof s.tone === "string" ? s.tone : undefined };
      } catch (e) {
        if (!(e instanceof RecordError)) throw e;
        return null;
      }
    }),
  );
  return out.filter((x): x is Stat => x !== null);
}

export async function loadBlockData(
  original: Block,
  blueprint: Blueprint,
  store: RecordStore,
  ctx: QueryContext & {
    recordId?: string;
    calendar?: { view: CalendarView; anchor: LocalDate };
    extra?: { filters: RecordFilter[]; search?: { q: string; links?: string[] } };
    /** Extra filters for a calendar's layers, by table (the build site picked above it). */
    layerFilters?: Record<string, RecordFilter[] | null>;
  } = {},
): Promise<BlockData> {
  if (original.type === "notes") return { kind: "static" };
  if (original.type === "header") return { kind: "header", stats: await headerStats(blueprint, store, original.options?.stats, ctx) };
  if (!["table", "list", "gallery", "board", "calendar", "number", "form", "details", "activity", "document", "clock"].includes(original.type)) return { kind: "unsupported" };
  if (!original.source) return { kind: "error", message: "This block has no data source yet." };
  const table = blueprint.tables.find((t) => t.id === original.source!.table);
  if (!table) return { kind: "error", message: "The table behind this block no longer exists." };
  // On a record page, "@record" in a filter is the record the page is about.
  const scoped = (original.source.filters ?? []).some((f) => f.value === RECORD_TOKEN);
  if ((scoped || original.type === "details" || original.type === "activity" || original.type === "document") && !ctx.recordId) return { kind: "error", message: "This part shows one record; it appears on that record's page." };
  const block = (scoped ? { ...original, source: { ...original.source, filters: original.source.filters!.map((f) => (f.value === RECORD_TOKEN ? { ...f, value: ctx.recordId } : f)) } } : original) as Block & { source: NonNullable<Block["source"]> };

  try {
    switch (block.type) {
      case "number": {
        const value = await aggregateOf(blueprint, store, block.source, ctx);
        return { kind: "number", table, value, field: table.fields.find((f) => f.id === block.source!.field) };
      }

      case "document": {
        const def = documentFor(blueprint, table.id);
        if (!def) return { kind: "error", message: `${table.label} isn't set up as a quote or invoice yet.` };
        const [record] = await store.getMany(table.id, [ctx.recordId!]);
        if (!record) return { kind: "error", message: "This record was deleted." };
        const today = isoDate(localToday(ctx.now ?? new Date(), blueprint.business.timezone));
        const view = await loadDocument(blueprint, def, record, store, today);
        // An accepted quote can become an invoice (or shows the one it became).
        const inv = def.kind === "quote" ? blueprint.documents?.find((d) => d.kind === "invoice" && d.from?.document === def.id) : undefined;
        let invoice: { table: string; id: string } | null | undefined;
        if (inv) {
          const { records } = await store.query(buildRecordQuery(blueprint, { table: inv.table, filters: [{ field: inv.from!.link, op: "eq", value: record.id }], limit: 1 }, ctx));
          invoice = records[0] ? { table: inv.table, id: records[0].id } : null;
        }
        return { kind: "document", view, invoice, canInvoice: !!inv && view.state === "accepted", linkKept: documentKeepsFromStaff(blueprint, def) };
      }

      case "activity": {
        // The record and what hangs under it: a job's lines and payments, a client's bookings.
        const ids = [ctx.recordId!];
        for (const child of blueprint.tables) {
          for (const f of child.fields) {
            if (f.type !== "link" || f.to !== table.id || f.multiple) continue;
            const { records } = await store.query(buildRecordQuery(blueprint, { table: child.id, filters: [{ field: f.id, op: "eq", value: ctx.recordId! }], limit: 50 }, ctx));
            ids.push(...records.map((r) => r.id));
          }
        }
        return { kind: "activity", rows: store.history ? await store.history(ids, Math.min(opt(block.options?.limit, isNum) ?? 25, 100)) : [] };
      }

      case "clock": {
        const spec = clockSpec(blueprint, block);
        if (typeof spec === "string") return { kind: "error", message: spec };
        const people = await queryBlock(blueprint, store, { table: spec.people.id, filters: spec.active ? [{ field: spec.active.id, op: "eq", value: true }] : [], limit: 100 }, ctx);
        const open = await queryBlock(blueprint, store, { table: table.id, filters: [{ field: spec.end.id, op: "empty" }, { field: spec.start.id, op: "not_empty" }], limit: 200 }, ctx);
        // Jobs to pick when clocking in: the block's own filters (open jobs), newest first.
        const jobFilters = Array.isArray(block.options?.jobFilters) ? (block.options.jobFilters as RecordFilter[]).filter((f) => f && typeof f.field === "string" && spec.jobs?.fields.some((x) => x.id === f.field)) : [];
        const jobs = spec.jobs ? await queryBlock(blueprint, store, { table: spec.jobs.id, filters: jobFilters, sort: [{ field: "_created_at", dir: "desc" }], limit: 100 }, ctx) : undefined;
        // "Front brakes · Unit 14253": a job's name with what it's on (its first link: the unit).
        const on = spec.jobs?.fields.find((f): f is Extract<Field, { type: "link" }> => f.type === "link" && !f.multiple && f.to !== spec.people.id && f.id !== spec.jobs!.primaryField);
        const onTable = on ? blueprint.tables.find((t) => t.id === on.to) : undefined;
        const onIds = on ? [...new Set((jobs?.records ?? []).map((r) => r.data[on.id]).filter((v): v is string => typeof v === "string"))] : [];
        const onLabels = new Map(on && onTable && onIds.length ? (await store.getMany(onTable.id, onIds)).map((r) => [r.id, recordLabel(onTable, r)] as const) : []);
        const jobList = (jobs?.records ?? []).map((r) => {
          const what = on ? onLabels.get(String(r.data[on.id] ?? "")) : undefined;
          return { id: r.id, label: what ? `${recordLabel(spec.jobs!, r)} · ${what}` : recordLabel(spec.jobs!, r) };
        });
        const jobLabels: LinkLabels = Object.fromEntries(jobList.map((j) => [j.id, j.label]));
        // A job someone is on that the list leaves out (closed since) still shows its name.
        const missing = spec.job ? open.records.map((r) => String(r.data[spec.job!.id] ?? "")).filter((id) => id && !jobLabels[id]) : [];
        if (missing.length && spec.jobs) for (const r of await store.getMany(spec.jobs.id, [...new Set(missing)])) jobLabels[r.id] = recordLabel(spec.jobs, r);
        const rows = clockRows(spec, people.records.map((r) => ({ id: r.id, label: recordLabel(spec.people, r) })).sort((a, b) => a.label.localeCompare(b.label)), open.records, jobLabels);
        return { kind: "clock", table, rows, jobs: jobList, fields: { person: spec.person.id, start: spec.start.id, end: spec.end.id, ...(spec.job ? { job: spec.job.id } : {}) }, peopleLabel: spec.people.label, ...(spec.job ? { jobLabel: spec.job.label } : {}) };
      }

      case "details": {
        const [record] = await store.getMany(table.id, [ctx.recordId!]);
        if (!record) return { kind: "error", message: "This record was deleted." };
        return { kind: "details", table, record, labels: await linkLabels(blueprint, table, [record], store) };
      }

      case "form": {
        const fields = formFieldsFor(table, block.options?.fields);
        const choices: Record<string, { id: string; label: string; parent?: string }[]> = {};
        await Promise.all(
          fields.map(async (f) => {
            if (f.type === "link") choices[f.id] = await groupsFor(blueprint, f, store, ctx).then((g) => g.map(({ id, label }) => ({ id: id!, label })));
          }),
        );
        // Pickers narrowed by another on the form (pets by owner): each option carries its parent.
        const narrowed = narrowings(blueprint.tables, table.id, fields.map((f) => f.id));
        const narrow: Record<string, string> = {};
        for (const [childId, n] of Object.entries(narrowed)) {
          const child = fields.find((f) => f.id === childId);
          if (!child || child.type !== "link") continue;
          const { records } = await store.query(buildRecordQuery(blueprint, { table: child.to, limit: 500 }, ctx));
          const parentOf = new Map(records.map((r) => [r.id, Array.isArray(r.data[n.via]) ? String((r.data[n.via] as unknown[])[0] ?? "") : String(r.data[n.via] ?? "")]));
          const parentLabels = new Map((choices[n.parent] ?? []).map((o) => [o.id, o.label]));
          choices[childId] = (choices[childId] ?? []).map((o) => {
            const p = parentOf.get(o.id);
            return { ...o, ...(p ? { parent: p, label: parentLabels.has(p) ? `${o.label} · ${parentLabels.get(p)}` : o.label } : {}) };
          });
          narrow[childId] = n.parent;
        }
        return { kind: "form", table, fields, choices, ...(Object.keys(narrow).length ? { narrow } : {}) };
      }

      case "board":
      case "calendar": {
        const filters: RecordFilter[] = [...(block.source.filters ?? [])];
        let openEnds: RecordFilter[] | undefined;
        let stretch: ((dateField: Field, endField?: Field) => { filters: RecordFilter[]; openEnds?: RecordFilter[] }) | undefined;
        if (block.type === "calendar") {
          const dateField = calendarField(table, block);
          if (!dateField) return { kind: "error", message: `${table.label} has no date field to show on a calendar.` };
          const endField = table.fields.find((f) => f.id === block.options?.endField && (f.type === "date" || f.type === "datetime"));
          // Just the stretch shown (a day, a week, a month's weeks), as days from today.
          const tz = ctx.timezone ?? blueprint.business.timezone;
          const today = localToday(ctx.now ?? new Date(), tz);
          const { view, anchor } = ctx.calendar ?? calendarState(block, undefined, today);
          const { start, days } = calendarPeriod(view, anchor);
          const from = daysFrom(today, start);
          const to = from + days - 1;
          const tok = (n: number) => (n === 0 ? "@today" : `@today${n > 0 ? "+" : "-"}${Math.abs(n)}d`);
          // Jobs that span days: anything that starts before the stretch ends and ends after it starts.
          stretch = (d, e) =>
            e
              ? {
                  filters: [{ field: d.id, op: "lt", value: tok(to + 1) }, { field: e.id, op: "gte", value: tok(from) }],
                  openEnds: [{ field: e.id, op: "empty" }, { field: d.id, op: "gte", value: tok(from) }, { field: d.id, op: "lt", value: tok(to + 1) }],
                }
              : { filters: [{ field: d.id, op: "gte", value: tok(from) }, { field: d.id, op: "lt", value: tok(to + 1) }] };
          const s = stretch(dateField, endField);
          filters.push(...s.filters);
          openEnds = s.openEnds;
        }
        const gf = groupField(table, block);
        if (block.type === "board" && !gf) return { kind: "error", message: `Pick a status or choice field to group ${table.label} by.` };
        let { records, total } = await queryBlock(blueprint, store, { table: table.id, filters: [...filters, ...(ctx.extra?.filters ?? [])], ...(ctx.extra?.search ? { search: ctx.extra.search } : {}), sort: block.source.sort ?? [], limit: DEFAULT_LIMITS[block.type] }, ctx);
        // Ones with no end yet (someone still on the clock, a job not finished) that start in the stretch.
        if (block.type === "calendar" && openEnds) {
          const open = await queryBlock(blueprint, store, { table: table.id, filters: [...(block.source.filters ?? []), ...openEnds, ...(ctx.extra?.filters ?? [])], ...(ctx.extra?.search ? { search: ctx.extra.search } : {}), sort: block.source.sort ?? [], limit: DEFAULT_LIMITS.calendar }, ctx);
          const seen = new Set(records.map((r) => r.id));
          const more = open.records.filter((r) => !seen.has(r.id));
          records = [...records, ...more];
          total += more.length;
        }
        const [labels, groups, positions] = await Promise.all([
          linkLabels(blueprint, table, records, store),
          gf ? groupsFor(blueprint, gf, store, ctx) : undefined,
          block.type === "board" && gf && store.positions ? store.positions(table.id, gf.id, records.map((r) => r.id)) : [],
        ]);
        // Boards: the order owners dragged cards into within each column (engine/boardOrder).
        if (positions.length && gf) {
          const known = new Set((groups ?? []).map((g) => g.id));
          records = inBoardOrder(records, (r) => { const k = columnKey(r.data[gf.id]); return k !== null && known.has(k) ? k : null; }, positions);
        }
        // Other tables on the same days (a project's jobs beside the project start dates).
        const layers: LayerData[] = [];
        if (stretch) {
          for (const l of calendarLayers(blueprint, block)) {
            // null: one place is picked and this layer can't say which place it's at.
            if (ctx.layerFilters?.[l.table.id] === null) continue;
            const s = stretch(l.field, l.endField);
            const more = ctx.layerFilters?.[l.table.id] ?? [];
            const got = await queryBlock(blueprint, store, { table: l.table.id, filters: [...s.filters, ...more], sort: [], limit: DEFAULT_LIMITS.calendar }, ctx);
            let rows = got.records;
            if (s.openEnds) {
              const open = await queryBlock(blueprint, store, { table: l.table.id, filters: [...s.openEnds, ...more], sort: [], limit: DEFAULT_LIMITS.calendar }, ctx);
              const seen = new Set(rows.map((r) => r.id));
              rows = [...rows, ...open.records.filter((r) => !seen.has(r.id))];
            }
            layers.push({ table: l.table, records: rows, labels: await linkLabels(blueprint, l.table, rows, store), field: l.field.id, ...(l.endField ? { endField: l.endField.id } : {}) });
          }
        }
        return { kind: "records", table, records, total, labels, groups, ...(layers.length ? { layers } : {}) };
      }

      case "table":
      case "gallery":
      case "list": {
        const limit = Math.min(opt(block.options?.limit, isNum) ?? DEFAULT_LIMITS[block.type], 500);
        const { records, total } = await queryBlock(blueprint, store, { table: table.id, filters: [...(block.source.filters ?? []), ...(ctx.extra?.filters ?? [])], ...(ctx.extra?.search ? { search: ctx.extra.search } : {}), sort: block.source.sort ?? [], limit }, ctx);
        return { kind: "records", table, records, total, labels: await linkLabels(blueprint, table, records, store) };
      }
    }
  } catch (e) {
    if (e instanceof RecordError) return { kind: "error", message: e.message };
    throw e;
  }
  return { kind: "unsupported" };
}

/**
 * The table as blocks should show it: a rollup of a status/choice/date shows like that field (a
 * payment's "Lease status" is a coloured badge), a sum of money shows as money.
 */
export function displayTable(bp: Blueprint, table: Table): Table {
  const fields = table.fields.map((f): Field => {
    if (f.type !== "rollup") return f;
    const via = f.from ? undefined : table.fields.find((x) => x.id === f.via);
    const target = bp.tables.find((t) => t.id === (f.from ?? (via?.type === "link" ? via.to : undefined)));
    const src = target?.fields.find((x) => x.id === f.field);
    if (!src) return f;
    if (f.agg === "latest" || ((f.agg === "min" || f.agg === "max") && (src.type === "date" || src.type === "datetime")))
      return { ...src, id: f.id, label: f.label, required: false, ...("derive" in src ? { derive: undefined } : {}) } as Field;
    if (!f.format && src.type === "money" && f.agg !== "count") return { ...f, format: "money" };
    return f;
  });
  return { ...table, fields };
}
