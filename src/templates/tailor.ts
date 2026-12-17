import { Blueprint, isComputedField, type Field, type Table } from "@/schema/blueprint";
import type { RecordRow } from "@/schema/records";
import { newId } from "@/engine/editing";
import { checkDataRules } from "@/engine/dataRules";
import { sampleRecords } from "@/engine/sampleRecords";
import { addDays, isoDate, localDateTimeToIso, localToday } from "@/engine/dates";
import { resolve, resolveSeed, type Answers, type Question, type Seed, type Template } from "./types";
import { PEOPLE } from "@/engine/websiteAnswers";

/**
 * Onboarding's plan, shaped for one business by a model: the ready-made app stays underneath and
 * the model only renames things in the owner's words, adds or drops a few fields, suggests
 * starting items and writes believable sample records for the preview. Every change is checked on
 * its own against the blueprint's rules and dropped if it would break anything, so the worst a bad
 * answer can do is leave the template as it was.
 */

export const ADDABLE_TYPES = ["text", "long_text", "number", "money", "date", "phone", "email", "checkbox", "choice"] as const;
type AddableType = (typeof ADDABLE_TYPES)[number];

export interface Tailoring {
  /** The ready-made app it was written for; ignored for any other. */
  templateId: string;
  /** New labels: "pg_x", "pg_x.blk_y" (block title), "tbl_x", "tbl_x.fld_y", "tbl_x.fld_y.opt_z". */
  rename: { id: string; label: string }[];
  addFields: { table: string; label: string; type: AddableType; options?: string[] }[];
  /** "tbl_x.fld_y" */
  dropFields: string[];
  /** Preview-only records, by column label (never saved): values as the model wrote them. */
  samples: { table: string; columns: string[]; rows: string[][] }[];
}

export interface TailorResult {
  tailoring: Tailoring;
  /** Starting items and switches the model suggests: shown pre-filled, still asked. */
  suggested: Answers;
}

const LIMITS = { rename: 40, addFields: 6, dropFields: 6, samples: 10, rows: 6, columns: 12, cell: 120, options: 12 };

/** The structured reply the model must give (JSON schema, strict). */
export const TAILOR_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["rename", "addFields", "dropFields", "suggest", "samples"],
  properties: {
    rename: {
      type: "array",
      description: "Only labels the owner would call something else.",
      items: { type: "object", additionalProperties: false, required: ["id", "label"], properties: { id: { type: "string" }, label: { type: "string" } } },
    },
    addFields: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["table", "label", "type", "options"],
        properties: { table: { type: "string" }, label: { type: "string" }, type: { type: "string", enum: [...ADDABLE_TYPES] }, options: { type: "array", items: { type: "string" } } },
      },
    },
    dropFields: { type: "array", items: { type: "string" } },
    suggest: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["question", "values"], properties: { question: { type: "string" }, values: { type: "array", items: { type: "string" } } } },
    },
    samples: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["table", "columns", "rows"],
        properties: { table: { type: "string" }, columns: { type: "array", items: { type: "string" } }, rows: { type: "array", items: { type: "array", items: { type: "string" } } } },
      },
    },
  },
} as const;

const clean = (v: unknown, max = 40) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const lower = (s: string) => s.trim().toLowerCase();

/** Words naming a field that holds a form of id, so it's never offered for removal or filled with made-up ids. */
const mentions = (text: string, id: string) => new RegExp(`(?<![a-z0-9_])${id}(?![a-z0-9_])`).test(text);

/**
 * May this field be taken out? Not the title, not required, not a link or a worked-out value, and
 * nothing else in the setup uses it (pages, automations, documents, other fields). Errs on keeping.
 */
export function removable(bp: Blueprint, table: Table, field: Field): boolean {
  if (field.id === table.primaryField || field.required || field.type === "link" || isComputedField(field)) return false;
  const rest = {
    ...bp,
    // Table columns that list it are simply updated, so they don't count as a use.
    pages: bp.pages.map((p) => ({ ...p, layout: { ...p.layout, blocks: p.layout.blocks.map((b) => (b.source?.table === table.id && b.options?.columns ? { ...b, options: { ...b.options, columns: undefined } } : b)) } })),
    // Other fields' own ids (fld_name is in many tables) aren't uses; what they point at is.
    tables: bp.tables.map((t) => ({ ...t, primaryField: undefined, fields: t.fields.filter((f) => !(t.id === table.id && f.id === field.id)).map(({ id, ...f }) => (void id, f)) })),
  };
  return !mentions(JSON.stringify(rest), field.id);
}

/** Keeps a change only if the setup still passes every check (and no data rule newly fails). */
function attempt(bp: Blueprint, change: (draft: Blueprint) => boolean, rules: number): Blueprint {
  const draft = structuredClone(bp);
  try {
    if (!change(draft)) return bp;
  } catch {
    return bp;
  }
  const parsed = Blueprint.safeParse(draft);
  if (!parsed.success || checkDataRules(parsed.data).length > rules) return bp;
  return parsed.data;
}

/** The template's blueprint with the model's changes that hold up; anything else is left as it was. */
export function applyTailoring(bp: Blueprint, t: Tailoring | null | undefined, templateId: string): Blueprint {
  if (!t || t.templateId !== templateId) return bp;
  const rules = checkDataRules(bp).length;
  let out = bp;
  for (const r of (t.rename ?? []).slice(0, LIMITS.rename)) {
    const label = clean(r?.label);
    const [a, b, c] = String(r?.id ?? "").split(".");
    if (!label || !a) continue;
    out = attempt(out, (d) => {
      if (a.startsWith("pg_")) {
        const page = d.pages.find((p) => p.id === a);
        if (!page) return false;
        if (!b) {
          page.label = label;
          return true;
        }
        const block = page.layout.blocks.find((x) => x.id === b);
        if (!block) return false;
        block.options = { ...block.options, title: label };
        return true;
      }
      const table = d.tables.find((x) => x.id === a);
      if (!table) return false;
      if (!b) {
        table.label = label;
        return true;
      }
      const field = table.fields.find((f) => f.id === b);
      if (!field) return false;
      if (!c) {
        field.label = label;
        return true;
      }
      const option = "options" in field ? field.options.find((o) => o.id === c) : undefined;
      if (!option) return false;
      option.label = label;
      return true;
    }, rules);
  }
  for (const f of (t.addFields ?? []).slice(0, LIMITS.addFields)) {
    const label = clean(f?.label);
    if (!label || !ADDABLE_TYPES.includes(f?.type)) continue;
    out = attempt(out, (d) => {
      const table = d.tables.find((x) => x.id === f.table);
      if (!table || table.fields.some((x) => lower(x.label) === lower(label))) return false;
      const id = newId("fld", label, new Set(table.fields.map((x) => x.id)));
      if (f.type === "choice") {
        const taken = new Set<string>();
        const labels = [...new Set((f.options ?? []).map((o) => clean(o)).filter(Boolean))].slice(0, LIMITS.options);
        if (labels.length < 2) return false;
        table.fields.push({ id, label, type: "choice", options: labels.map((l) => ({ id: newId("opt", l, taken), label: l })) } as Field);
      } else table.fields.push({ id, label, type: f.type } as Field);
      return true;
    }, rules);
  }
  for (const ref of (t.dropFields ?? []).slice(0, LIMITS.dropFields)) {
    const [tid, fid] = String(ref ?? "").split(".");
    out = attempt(out, (d) => {
      const table = d.tables.find((x) => x.id === tid);
      const field = table?.fields.find((x) => x.id === fid);
      if (!table || !field || !removable(d, table, field) || table.fields.length <= 2) return false;
      table.fields = table.fields.filter((x) => x.id !== fid);
      for (const p of d.pages)
        for (const b of p.layout.blocks)
          if (b.source?.table === tid && Array.isArray(b.options?.columns)) b.options = { ...b.options, columns: (b.options.columns as unknown[]).filter((x) => x !== fid) };
      return true;
    }, rules);
  }
  return out;
}

/** Keeps only the shape the code expects (anything from the browser or the model goes through this). */
export function cleanTailoring(raw: unknown, templateId: string): Tailoring | null {
  const r = raw as Partial<Record<keyof Tailoring, unknown>> | null;
  if (!r || typeof r !== "object") return null;
  const arr = (v: unknown, n: number) => (Array.isArray(v) ? v.slice(0, n) : []);
  const str = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
  return {
    templateId,
    rename: arr(r.rename, LIMITS.rename).map((x) => ({ id: str(x?.id, 140), label: clean(x?.label) })).filter((x) => x.id && x.label),
    addFields: arr(r.addFields, LIMITS.addFields)
      .map((x) => ({ table: str(x?.table, 70), label: clean(x?.label), type: x?.type as AddableType, ...(Array.isArray(x?.options) && x.options.length ? { options: arr(x.options, LIMITS.options).map((o) => clean(o)).filter(Boolean) } : {}) }))
      .filter((x) => x.table && x.label && ADDABLE_TYPES.includes(x.type)),
    dropFields: arr(r.dropFields, LIMITS.dropFields).map((x) => str(x, 140)).filter(Boolean),
    samples: arr(r.samples, LIMITS.samples)
      .map((s) => ({
        table: str(s?.table, 70),
        columns: arr(s?.columns, LIMITS.columns).map((c) => clean(c, 60)),
        rows: arr(s?.rows, LIMITS.rows).map((row) => arr(row, LIMITS.columns).map((v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, LIMITS.cell) : ""))),
      }))
      .filter((s) => s.table && s.columns.length && s.rows.length),
  };
}

/** Starting items and switches the model suggested, kept to real questions and real options. */
export function cleanSuggestions(raw: unknown, template: Template): Answers {
  const out: Answers = {};
  for (const s of Array.isArray(raw) ? raw.slice(0, 10) : []) {
    const q = template.questions.find((x) => x.id === (s as { question?: unknown })?.question);
    const values = ((s as { values?: unknown })?.values ?? []) as unknown[];
    if (!q || !Array.isArray(values)) continue;
    // People's names are never made up: only the owner or their website says who works there.
    if (PEOPLE.has(q.id)) continue;
    const strings = values.filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean);
    if (q.kind === "list") {
      const v = [...new Set(strings.map((x) => x.slice(0, 60)))].slice(0, Math.min(q.max, 12));
      if (v.length) out[q.id] = v;
    } else if (q.kind === "multi") {
      const v = [...new Set(strings.filter((x) => q.options.some((o) => o.id === x)))];
      if (v.length) out[q.id] = v;
    }
  }
  return out;
}

// ---------- the instructions ----------

function describeField(bp: Blueprint, t: Table, f: Field): string {
  const bits: string[] = [f.type];
  if (f.id === t.primaryField) bits.push("each record's name");
  if (f.type === "link") bits.push(`link to ${bp.tables.find((x) => x.id === f.to)?.label ?? f.to}`);
  if ((f.type === "status" || f.type === "choice") && "options" in f) bits.push(`options: ${f.options.map((o) => `${o.id} = ${o.label}`).join(", ")}`);
  if (isComputedField(f)) bits.push("worked out automatically: never fill");
  else if (f.type === "file" || f.type === "hours" || f.type === "person") bits.push("never fill");
  else if (removable(bp, t, f)) bits.push("removable");
  return `- ${t.id}.${f.id}: ${f.label} (${bits.join("; ")})`;
}

const describeQuestion = (q: Question, a: Answers, from: Set<string>) => {
  const label = resolve(q.label, a);
  const now = a[q.id];
  const given = from.has(q.id) ? " (the owner said so)" : "";
  if (q.kind === "list") return `- ${q.id} (list of names, up to ${q.max}): ${label} Now: ${(Array.isArray(now) && now.length ? now : (q.defaultFor?.(a) ?? q.default)).join(", ")}${given}`;
  if (q.kind === "multi") return `- ${q.id} (pick any): ${label} Options: ${q.options.map((o) => `${o.id} = ${o.label}`).join("; ")}. Now: ${(Array.isArray(now) ? now : q.default).join(", ")}${given}`;
  return null;
};

/** The instructions: the ready-made app as it stands for these answers, and what may change. */
export function tailorPrompt(template: Template, bp: Blueprint, seed: Seed[], answers: Answers, given: string[]): string {
  const from = new Set(given);
  const tables = bp.tables
    .map((t) => {
      const starts = seed.filter((s) => s.table === t.id).map((s) => s.data[t.primaryField ?? ""]).filter((v): v is string => typeof v === "string" && !v.startsWith("@ref:") && !v.startsWith("opt_"));
      return [`## ${t.id}: ${t.label}`, ...t.fields.map((f) => describeField(bp, t, f)), ...(starts.length ? [`Starts with: ${starts.join(", ")}`] : [])].join("\n");
    })
    .join("\n\n");
  const pages = bp.pages
    .filter((p) => !p.recordOf)
    .map((p) => `- ${p.id}: ${p.label}. Blocks: ${p.layout.blocks.map((b) => `${p.id}.${b.id} ${b.type}${typeof b.options?.title === "string" ? ` "${b.options.title}"` : ""}`).join("; ")}`)
    .join("\n");
  const questions = template.questions.map((q) => describeQuestion(q, answers, from)).filter(Boolean).join("\n");
  return `A small-business owner described their business (their words are the message). Tailor Waves will set up the ready-made app "${template.label}" for them. Shape it to their business, and write sample records so they can see it working before they sign up.

Their business: ${bp.business.name}

Tables (fields as table.field: label):

${tables}

Pages:
${pages}

Questions:
${questions || "- none"}

What to return:
- rename: new labels, only where this owner would call something differently (their trade's own words: "Stations" for chairs, "Clients" for customers, a block title that fits). Ids exactly as listed (pg_x, pg_x.blk_y, tbl_x, tbl_x.fld_y, tbl_x.fld_y.opt_z). Labels 1 to 3 words, sentence case, in the owner's language. Most labels stay as they are.
- addFields: up to 3 fields this business clearly needs that nothing above covers. type is one of ${ADDABLE_TYPES.join(", ")}; for choice, 2 to 8 options, else options [].
- dropFields: only fields marked removable that clearly don't fit this business, as table.field. Usually none.
- suggest: for list questions the owner didn't answer, the starting items such a business really has (their own names if they gave any); for pick-any questions, the option ids that fit what they asked for. Leave out questions the owner already answered.
- samples: for each table, 3 to 4 believable rows as this business would really have them: realistic local names, prices that fit this trade, things in different states. columns are field labels after your renames (added fields too); skip fields marked "never fill". Values are short text: amounts as plain numbers (650), dates as days from today (-12, 0, +5), date-times as days and a time (+1 14:30), options by their label, links by the name of the linked record (one of the other table's sample rows or starting items), tick boxes as yes or no. For a table that starts with items, use those items' names.
Keep it compact: no notes or explanations.`;
}

// ---------- sample records for the preview ----------

/** Stable made-up ids, so the same plan always shows the same records. */
const rowId = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;

function coerce(f: Field, raw: string, today: ReturnType<typeof localToday>, tz: string): unknown {
  const v = raw.trim();
  if (!v) return undefined;
  switch (f.type) {
    case "text":
    case "long_text":
    case "phone":
    case "email":
      return v.slice(0, 200);
    case "number":
    case "money": {
      const n = Number(v.replace(/[^0-9.\-]/g, ""));
      return Number.isFinite(n) && v.match(/\d/) ? Math.abs(n) : undefined;
    }
    case "checkbox":
      return /^(yes|y|true|1|x|✓)$/i.test(v);
    case "date": {
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
      const m = /^([+-]?\d{1,4})$/.exec(v) ?? (/^today$/i.test(v) ? ["", "0"] : null);
      return m ? isoDate(addDays(today, Number(m[1]))) : undefined;
    }
    case "datetime": {
      const m = /^([+-]?\d{1,4})?\s*(\d{1,2}):(\d{2})$/.exec(v);
      if (!m) return undefined;
      const day = isoDate(addDays(today, Number(m[1] ?? 0)));
      return localDateTimeToIso(`${day}T${m[2].padStart(2, "0")}:${m[3]}`, tz) ?? undefined;
    }
    case "status":
    case "choice": {
      const pick = (s: string) => f.options.find((o) => lower(o.label) === lower(s) || o.id === s.trim())?.id;
      if (f.multiple) {
        const ids = v.split(",").map(pick).filter((x): x is string => !!x);
        return ids.length ? ids : undefined;
      }
      return pick(v);
    }
    default:
      return undefined;
  }
}

/**
 * The records the preview shows: the app's real starting items first (with the model's details
 * for them, like which chair is rented), the model's sample rows for the other tables, and made-up
 * rows for any table still empty. Links name records and are matched by name.
 */
export function previewRecords(bp: Blueprint, seed: Seed[], samples: Tailoring["samples"] | undefined, now = new Date()): RecordRow[] {
  const tz = bp.business.timezone || "UTC";
  const today = localToday(now, tz);
  let n = 0;
  const at = (i: number) => new Date(now.getTime() - (14 - i) * 86_400_000).toISOString();
  const rows: RecordRow[] = [];
  const known = (t: Table) => new Set(t.fields.map((f) => f.id));

  // 1. Starting items the app will really have.
  const refs = new Map<string, string>();
  for (const s of seed) {
    const t = bp.tables.find((x) => x.id === s.table);
    if (!t) continue;
    const id = rowId(++n);
    const fields = known(t);
    const data = Object.fromEntries(Object.entries(resolveSeed(s.data, refs)).filter(([k]) => fields.has(k)));
    if (s.ref) refs.set(s.ref, id);
    rows.push({ id, tableId: t.id, data, createdAt: at(rows.length % 14), updatedAt: at(rows.length % 14) });
  }

  // 2. The model's rows; links wait until every table has its rows.
  const pendingLinks: { row: RecordRow; field: Field & { type: "link" }; value: string; index: number }[] = [];
  for (const s of samples ?? []) {
    const t = bp.tables.find((x) => x.id === s.table);
    if (!t) continue;
    const cols = s.columns.map((c) => t.fields.find((f) => f.id === c) ?? t.fields.find((f) => lower(f.label) === lower(c)));
    const title = t.fields.find((f) => f.id === t.primaryField);
    const seeded = rows.filter((r) => r.tableId === t.id);
    s.rows.slice(0, LIMITS.rows).forEach((cells, i) => {
      const data: Record<string, unknown> = {};
      const links: typeof pendingLinks = [];
      cols.forEach((f, ci) => {
        const raw = cells[ci] ?? "";
        if (!f || isComputedField(f) || !raw.trim()) return;
        if (f.type === "link") links.push({ row: null as unknown as RecordRow, field: f, value: raw, index: i });
        else {
          const v = coerce(f, raw, today, tz);
          if (v !== undefined) data[f.id] = v;
        }
      });
      // A starting item the model described (Chair 2: rented): its details join that item.
      const name = title ? data[title.id] : undefined;
      const same = typeof name === "string" ? seeded.find((r) => lower(String(r.data[title!.id] ?? "")) === lower(name)) : undefined;
      if (seeded.length && !same) return; // the owner's own list is what the app starts with
      const row = same ?? { id: rowId(++n), tableId: t.id, data: {}, createdAt: at(i), updatedAt: at(i) };
      row.data = same ? { ...data, ...row.data, ...Object.fromEntries(Object.entries(data).filter(([k]) => k !== title?.id)) } : data;
      if (!same) {
        if (title && title.type !== "link" && row.data[title.id] === undefined) return;
        rows.push(row);
      }
      for (const l of links) pendingLinks.push({ ...l, row });
    });
  }

  // 3. Made-up rows for tables nobody filled.
  const empty = bp.tables.filter((t) => !rows.some((r) => r.tableId === t.id));
  if (empty.length) {
    const made = sampleRecords(bp, now, 4).filter((r) => empty.some((t) => t.id === r.tableId));
    for (const r of made) rows.push({ ...r, id: rowId(++n) });
    // Their links pointed at made-up ids of other tables: point them at records that exist.
    for (const r of rows.filter((x) => made.some((m) => m.tableId === x.tableId))) {
      const t = bp.tables.find((x) => x.id === r.tableId)!;
      for (const f of t.fields) if (f.type === "link") delete r.data[f.id];
    }
    empty.forEach((t) => {
      const mine = rows.filter((r) => r.tableId === t.id);
      for (const f of t.fields)
        if (f.type === "link") {
          const pool = rows.filter((r) => r.tableId === f.to);
          if (pool.length) mine.forEach((r, i) => (r.data[f.id] = f.multiple ? [pool[i % pool.length].id] : pool[(i * 3 + 1) % pool.length].id));
        }
    });
  }

  // 4. Links by name: the record whose name matches, else one in turn (never an id that doesn't exist).
  const nameOf = (r: RecordRow) => {
    const t = bp.tables.find((x) => x.id === r.tableId);
    const v = t?.primaryField ? r.data[t.primaryField] : undefined;
    return typeof v === "string" ? lower(v) : "";
  };
  for (const l of pendingLinks) {
    const pool = rows.filter((r) => r.tableId === l.field.to);
    if (!pool.length) continue;
    const find = (s: string) => pool.find((r) => nameOf(r) === lower(s)) ?? pool.find((r) => nameOf(r) && (nameOf(r).startsWith(lower(s)) || lower(s).startsWith(nameOf(r))));
    if (l.field.multiple) {
      const ids = l.value.split(",").map((s) => find(s)?.id).filter((x): x is string => !!x);
      l.row.data[l.field.id] = ids.length ? [...new Set(ids)] : [pool[l.index % pool.length].id];
    } else l.row.data[l.field.id] = (find(l.value) ?? pool[l.index % pool.length]).id;
  }
  // Required links left empty (a payment with no renter) read as broken: give them one.
  for (const t of bp.tables)
    for (const f of t.fields)
      if (f.type === "link" && f.required) {
        const pool = rows.filter((r) => r.tableId === f.to);
        rows.filter((r) => r.tableId === t.id && r.data[f.id] === undefined).forEach((r, i) => pool.length && (r.data[f.id] = f.multiple ? [pool[i % pool.length].id] : pool[i % pool.length].id));
      }
  return rows;
}
