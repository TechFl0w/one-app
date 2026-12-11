import type { Blueprint, Table } from "@/schema/blueprint";

/**
 * A business's data as files it can take anywhere (launch plan item 36). Pure: the route that
 * streams the zip is src/app/b/[businessId]/export/route.ts.
 */

export interface ExportRecord {
  id: string;
  table_id: string;
  data: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

/** One CSV cell, quoted when needed; a leading =, +, - or @ is defused so spreadsheets don't run it as a formula. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : JSON.stringify(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const isFile = (v: unknown): v is { name: string; path: string } => !!v && typeof v === "object" && "path" in v && "name" in v;

/** A value as a person reads it: choice labels, file names, lists joined with "; ". Links stay record ids (they match the id column of the linked table). */
export function cellText(field: Table["fields"][number] | undefined, v: unknown): string {
  if (v === null || v === undefined) return "";
  const one = (x: unknown): string => {
    if (field?.type === "choice") return field.options.find((o) => o.id === x)?.label ?? String(x);
    if (isFile(x)) return x.name;
    if (typeof x === "object") return JSON.stringify(x);
    return String(x);
  };
  return Array.isArray(v) ? v.map(one).join("; ") : one(v);
}

export function tableCsv(table: Table, records: ExportRecord[]): string {
  const fields = table.fields;
  const head = ["id", ...fields.map((f) => f.label), "created", "updated"];
  const rows = records.map((r) => [r.id, ...fields.map((f) => cellText(f, r.data[f.id])), r.created_at, r.updated_at]);
  return [head, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** A file name that's safe in a zip on every system. */
export const slug = (s: string, fallback: string) => s.normalize("NFKD").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").toLowerCase().slice(0, 60) || fallback;

/** File names for each table, unique even when two tables share a label. */
export function tableFileNames(bp: Blueprint): Map<string, string> {
  const used = new Set<string>();
  const out = new Map<string, string>();
  for (const t of bp.tables) {
    let name = slug(t.label, t.id);
    if (used.has(name)) name = `${name}-${t.id}`;
    used.add(name);
    out.set(t.id, name);
  }
  return out;
}

/** Every file a record points at (file fields, gallery lists, video posters), once each. */
export function recordFiles(bp: Blueprint, records: ExportRecord[]): { path: string; name: string }[] {
  const fileFields = new Map(bp.tables.map((t) => [t.id, t.fields.filter((f) => f.type === "file").map((f) => f.id)]));
  const seen = new Map<string, string>();
  for (const r of records) {
    for (const fid of fileFields.get(r.table_id) ?? []) {
      const v = r.data[fid];
      for (const f of Array.isArray(v) ? v : [v]) {
        if (!isFile(f)) continue;
        seen.set(f.path, f.name);
        const poster = (f as { poster?: unknown }).poster;
        if (typeof poster === "string") seen.set(poster, `poster-${f.name}.jpg`);
      }
    }
  }
  return [...seen].map(([path, name]) => ({ path, name }));
}

/** Where a stored file goes in the zip: its folder id keeps same-named files apart. */
export function zipPathForFile(path: string, name: string): string {
  const parts = path.split("/");
  return `files/${slug(parts[1] ?? "", "table")}/${slug(parts[2] ?? "", "file")}-${name.replace(/[\\/:*?"<>|]/g, "_").slice(-120)}`;
}

export function exportReadme(bp: Blueprint, counts: { tables: Record<string, number>; files: number; filesSkipped: number }, at: Date): string {
  const lines = [
    `${bp.business.name} — everything in Tailor Waves, exported ${at.toISOString().slice(0, 16).replace("T", " ")} UTC.`,
    "",
    "tables/<name>.csv    each table for a spreadsheet: one row per record, values as you see them.",
    "                     Links to other records show the linked record's id (its \"id\" column).",
    "tables/<name>.json   the same records exactly as stored (field ids, raw values).",
    "files/               every file attached to a record.",
    "blueprint.json       how the app is set up: tables, fields, pages, automations, website.",
    "payments.json, conversations.json, messages.json, emails.json   payments and customer messages.",
    "",
    ...bp.tables.map((t) => `${t.label}: ${counts.tables[t.id] ?? 0} records`),
    `Files: ${counts.files}`,
  ];
  if (counts.filesSkipped) lines.push(`${counts.filesSkipped} files were too large to include together; files-not-included.csv lists them with download links that work for 7 days.`);
  return lines.join("\n") + "\n";
}
