import type { Blueprint, SiteList, Table } from "@/schema/blueprint";
import type { RecordRow } from "@/schema/records";
import type { OwnerBackend } from "@/agent/types";
import { recordLabel } from "./blockData";
import { ENQUIRY_TABLE } from "./enquiries";

/**
 * Website lists: tables the website reads live (Website › Settings › Lists). The owner keeps
 * practitioners, fees, a menu or products in the app; website sections read them with
 * useSite().lists[key], so a change in the app shows on the site without touching the website.
 *
 * Only the fields a list names go public, only the records its `show` rule lets through, and a
 * link to a table that is also listed only keeps the records that list shows (an unpublished
 * practitioner's fees lose their practitioner, so the website can leave them out).
 */

/** One record as website code sees it: `id`, `name` (the record's label) and each listed field by its id. Files are storage paths here; siteData turns them into photo URLs. */
export type SiteListRow = { id: string; name: string } & Record<string, SiteListValue>;
export type SiteListValue = string | number | boolean | string[] | Record<string, { start: string; end: string }[]> | FilePath | FilePath[] | null;
type FilePath = { path: string; name?: string };
export type SiteLists = Record<string, SiteListRow[]>;

/** Field types a list can show. People (app users), formulas and rollups stay in the app. */
const SHOWABLE = new Set(["text", "long_text", "number", "money", "date", "datetime", "checkbox", "phone", "email", "hours", "choice", "status", "link", "file"]);

export const isShowable = (type: string) => SHOWABLE.has(type);

/** The lists the website reads (the draft's when previewing a draft: pass that blueprint). */
export const listsOf = (bp: Blueprint): SiteList[] => bp.site?.lists ?? [];

/** Does the record pass the list's `show` rule (a ticked "Show on website", or one of the chosen options)? */
export function shows(table: Table, list: SiteList, r: RecordRow): boolean {
  if (!list.show) return true;
  const f = table.fields.find((x) => x.id === list.show!.field);
  if (!f) return true;
  const v = r.data[f.id];
  if (f.type === "checkbox") return v === true;
  if (f.type === "choice" || f.type === "status") {
    const want = list.show.options ?? [];
    const has = Array.isArray(v) ? v : [v];
    return has.some((x) => typeof x === "string" && want.includes(x));
  }
  return v !== undefined && v !== null && v !== "" && v !== false;
}

const cmp = (a: unknown, b: unknown) => {
  if (a === b) return 0;
  if (a === undefined || a === null || a === "") return 1;
  if (b === undefined || b === null || b === "") return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true });
};

function value(bp: Blueprint, table: Table, fieldId: string, v: unknown, published: Map<string, Set<string>>): SiteListValue | undefined {
  const f = table.fields.find((x) => x.id === fieldId);
  if (!f || !isShowable(f.type) || v === undefined || v === null || v === "") return undefined;
  switch (f.type) {
    case "number":
    case "money":
      return typeof v === "number" && Number.isFinite(v) ? v : undefined;
    case "checkbox":
      return v === true;
    case "choice":
    case "status": {
      const label = (id: unknown) => f.options.find((o) => o.id === id)?.label;
      if (Array.isArray(v)) return v.map(label).filter((x): x is string => !!x);
      return label(v) ?? undefined;
    }
    case "link": {
      // A link to another listed table keeps only the records that list shows.
      const keep = published.get(f.to);
      const ok = (id: unknown): id is string => typeof id === "string" && (!keep || keep.has(id));
      if (Array.isArray(v)) return v.filter(ok);
      return ok(v) ? v : f.multiple ? [] : null;
    }
    case "file": {
      const one = (x: unknown): FilePath | undefined =>
        x && typeof x === "object" && typeof (x as { path?: unknown }).path === "string" ? { path: (x as { path: string }).path, ...(typeof (x as { name?: unknown }).name === "string" ? { name: (x as { name: string }).name } : {}) } : undefined;
      if (Array.isArray(v)) return v.map(one).filter((x): x is FilePath => !!x);
      return one(v) ?? undefined;
    }
    case "hours": {
      if (typeof v !== "object" || Array.isArray(v)) return undefined;
      const out: Record<string, { start: string; end: string }[]> = {};
      for (const [d, ranges] of Object.entries(v as Record<string, unknown>)) {
        if (!Array.isArray(ranges)) continue;
        const spans = ranges.filter((r): r is [string, string] => Array.isArray(r) && typeof r[0] === "string" && typeof r[1] === "string").map(([start, end]) => ({ start, end }));
        if (spans.length) out[d] = spans;
      }
      // No times on any day means none were set (not "closed all week"): leave it empty so the site hides it.
      return Object.keys(out).length ? out : undefined;
    }
    default:
      return typeof v === "string" ? v.slice(0, 8000) : typeof v === "number" || typeof v === "boolean" ? String(v) : undefined;
  }
}

/** Builds the lists from each listed table's records (pure: the records are loaded by the caller). */
export function buildSiteLists(bp: Blueprint, rowsByTable: Map<string, RecordRow[]>): SiteLists {
  const hidden = privateTables(bp);
  const lists = listsOf(bp).filter((l) => bp.tables.some((t) => t.id === l.table) && !hidden.has(l.table));
  // Which records each listed table shows (for links between lists). A table listed twice shows the union.
  const published = new Map<string, Set<string>>();
  for (const l of lists) {
    const table = bp.tables.find((t) => t.id === l.table)!;
    const set = published.get(l.table) ?? new Set<string>();
    for (const r of rowsByTable.get(l.table) ?? []) if (shows(table, l, r)) set.add(r.id);
    published.set(l.table, set);
  }
  const out: SiteLists = {};
  for (const l of lists) {
    const table = bp.tables.find((t) => t.id === l.table)!;
    const rows = (rowsByTable.get(l.table) ?? []).filter((r) => shows(table, l, r));
    const sortField = l.sort && table.fields.some((f) => f.id === l.sort!.field) ? l.sort : undefined;
    const sorted = [...rows].sort((a, b) => {
      const c = sortField ? cmp(a.data[sortField.field], b.data[sortField.field]) * (sortField.dir === "desc" ? -1 : 1) : 0;
      return c || recordLabel(table, a).localeCompare(recordLabel(table, b));
    });
    out[l.key] = sorted.map((r) => {
      const row: SiteListRow = { id: r.id, name: recordLabel(table, r) };
      for (const fid of l.fields) {
        // An empty field is null, so website code can leave its line out.
        row[fid] = value(bp, table, fid, r.data[fid], published) ?? null;
      }
      return row;
    });
  }
  return out;
}

/** Loads every listed table and builds the lists. A table that fails to load shows as an empty list. */
export async function loadSiteLists(bp: Blueprint, b: Pick<OwnerBackend, "query">): Promise<SiteLists> {
  const hidden = privateTables(bp);
  const tables = [...new Set(listsOf(bp).map((l) => l.table))].filter((t) => bp.tables.some((x) => x.id === t) && !hidden.has(t));
  if (!tables.length) return {};
  const loaded = await Promise.all(tables.map(async (t) => [t, await b.query({ table: t, filters: [], limit: 500 }).then((r) => r.records).catch(() => [] as RecordRow[])] as const));
  return buildSiteLists(bp, new Map(loaded));
}

/** Storage paths of every file the lists show (to sign them for the page). */
export function siteListPaths(lists: SiteLists | null | undefined): string[] {
  const out: string[] = [];
  for (const rows of Object.values(lists ?? {}))
    for (const r of rows)
      for (const v of Object.values(r)) {
        if (Array.isArray(v)) for (const x of v) { if (x && typeof x === "object" && "path" in x) out.push(x.path); }
        else if (v && typeof v === "object" && "path" in v && typeof v.path === "string") out.push(v.path);
      }
  return out;
}

/** The lists as website code sees them: file paths become photo URLs (a file with no URL is left out). */
export function siteListsForSite(lists: SiteLists | null | undefined, photos: Record<string, string>): Record<string, Record<string, unknown>[]> {
  const url = (x: FilePath) => photos[x.path];
  return Object.fromEntries(
    Object.entries(lists ?? {}).map(([k, rows]) => [
      k,
      rows.map((r) =>
        Object.fromEntries(
          Object.entries(r).flatMap(([f, v]) => {
            if (Array.isArray(v) && v.some((x) => x && typeof x === "object")) return [[f, (v as FilePath[]).map(url).filter(Boolean)]];
            if (v && typeof v === "object" && !Array.isArray(v) && "path" in v) return url(v as FilePath) ? [[f, url(v as FilePath)]] : [];
            return [[f, v]];
          }),
        ),
      ),
    ]),
  );
}

/** A short line per list for the assistant and the build guide: key, table, fields by id and label. */
export function describeSiteLists(bp: Blueprint): string[] {
  return listsOf(bp).map((l) => {
    const t = bp.tables.find((x) => x.id === l.table);
    if (!t) return `- lists.${l.key}: table ${l.table} is gone (shows nothing)`;
    const fields = l.fields.map((id) => {
      const f = t.fields.find((x) => x.id === id);
      return f ? `${id} "${f.label}" ${f.type}${f.type === "link" ? ` → ${f.to}` : ""}` : `${id} (gone)`;
    });
    const show = l.show ? t.fields.find((f) => f.id === l.show!.field) : undefined;
    return `- useSite().lists.${l.key}: "${t.label}" (${l.table}), rows { id, name, ${fields.join(", ")} }${show ? `; only records with "${show.label}"${l.show!.options?.length ? ` = ${l.show!.options.join("/")}` : " ticked"}` : ""}${l.sort ? `; sorted by ${l.sort.field}${l.sort.dir === "desc" ? " (desc)" : ""}` : ""}`;
  });
}

/**
 * A short fingerprint of what the lists show, part of a custom section's search-copy key: a fee
 * changed in the app makes the saved copy old, so visitors never see last week's prices in it.
 * Empty when the site lists nothing (search copies of sites without lists keep their keys).
 */
export function siteListsKey(lists: SiteLists | null | undefined): string {
  if (!lists || !Object.keys(lists).length) return "";
  const text = JSON.stringify(Object.entries(lists).sort(([a], [b]) => a.localeCompare(b)));
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return `${h1.toString(16)}${h2.toString(16)}:${text.length}`;
}

/**
 * Tables that hold the business's customers or their messages (clients, bookings, leads, enquiries):
 * never shown on the website, whoever asks.
 */
export function privateTables(bp: Blueprint): Set<string> {
  const out = new Set<string>([ENQUIRY_TABLE]);
  const sc = bp.scheduling;
  if (sc) {
    out.add(sc.clients.table);
    out.add(sc.bookings.table);
    if (sc.for) out.add(sc.for.table);
  }
  if (bp.site?.contact) out.add(bp.site.contact.table);
  if (bp.site?.draft?.site.contact) out.add(bp.site.draft.site.contact.table);
  return out;
}
