import { isComputedField, type Blueprint } from "@/schema/blueprint";

/**
 * Making the nightly integrity findings readable (control center › Integrity): findings are grouped
 * per kind, table and field, each group gets a built-in severity and explanation from what the
 * platform knows about that kind, and the AI assessment (server/integrityAi.ts) rewrites those for
 * the business at hand. Only setup facts and counts go to the model: no record values, file names
 * or duplicate values (the control center never reads a business's records).
 */

export type Severity = "action" | "check" | "fine";
export const SEVERITY_LABEL: Record<Severity, string> = { action: "Needs action", check: "Worth a look", fine: "No action needed" };
export const SEVERITY_ORDER: Severity[] = ["action", "check", "fine"];

export type FindingKindId = "bad_value" | "duplicate" | "orphan_table" | "missing_file" | "unused_file";

/** What each check means, in plain words (shown on the page and given to the model). */
export const KIND_EXPLAINED: Record<FindingKindId, string> = {
  bad_value: "A record holds a value its field wouldn’t accept today (wrong kind, an option that no longer exists, a link to a record that’s gone, or a typed-in value in a field the app calculates).",
  duplicate: "Several records share a value in a field that must be unique (for example two customers with the same email).",
  orphan_table: "Records of a table that was removed from the setup. They are kept on purpose, so undoing the removal brings the table back with its records.",
  missing_file: "A record points to an uploaded file that is no longer in storage, so the record shows a broken file or picture.",
  unused_file: "An uploaded file that no record points to (an upload that was replaced, uploaded twice, never attached, or whose record was deleted). It only takes storage.",
};

export interface RawFinding {
  kind: FindingKindId;
  tableId: string | null;
  recordId: string | null;
  fieldId: string | null;
  detail: string;
}

/** When a table left the setup and what it was called (from the setup history). */
export interface RemovedTable {
  label: string;
  removedAt: string;
}

export interface FindingGroup {
  key: string;
  kind: FindingKindId;
  table: string;
  inSetup: boolean;
  field: string | null;
  fieldType: string | null;
  /** Findings in the group; for removed tables and duplicates, the records involved. */
  count: number;
  records: number;
  /** Plain facts the platform is sure of (they go to the model too). */
  facts: string[];
  severity: Severity;
  title: string;
  explanation: string;
  nextStep: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const countIn = (detail: string) => Number(/^(\d+) /.exec(detail)?.[1] ?? 1);
const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Groups one business's findings and gives each group its built-in severity and wording. */
export function groupFindings(findings: RawFinding[], bp: Blueprint | null, removed: Map<string, RemovedTable> = new Map(), now = new Date()): FindingGroup[] {
  const groups = new Map<string, { kind: FindingKindId; tableId: string | null; fieldId: string | null; items: RawFinding[] }>();
  for (const f of findings) {
    // Removed tables are one group for the business, unused files one per table, the rest per field.
    const byField = f.kind === "bad_value" || f.kind === "duplicate" || f.kind === "missing_file";
    const tableId = f.kind === "orphan_table" ? null : f.tableId;
    const key = [f.kind, tableId ?? "", byField ? (f.fieldId ?? "") : "", f.kind === "bad_value" ? f.detail : ""].join("|");
    const g = groups.get(key) ?? { kind: f.kind, tableId, fieldId: byField ? f.fieldId : null, items: [] };
    g.items.push(f);
    groups.set(key, g);
  }
  const out: FindingGroup[] = [];
  for (const [key, g] of groups) {
    const table = bp?.tables.find((t) => t.id === g.tableId);
    const field = table?.fields.find((x) => x.id === g.fieldId);
    const gone = g.tableId ? removed.get(g.tableId) : undefined;
    const tableLabel = g.kind === "orphan_table" ? "Removed tables" : (table?.label ?? gone?.label ?? g.tableId ?? "Unknown table");
    const records = g.kind === "orphan_table" || g.kind === "duplicate" ? g.items.reduce((n, f) => n + countIn(f.detail), 0) : new Set(g.items.map((f) => f.recordId ?? f.detail)).size;
    const base = { key, kind: g.kind, table: tableLabel, inSetup: !!table, field: field?.label ?? g.fieldId, fieldType: field?.type ?? null, count: g.items.length, records };
    out.push({ ...base, ...judge(g.kind, base, g.items, field ? isComputedField(field) : false, removed, now) });
  }
  return out.sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || b.count - a.count);
}

type Judged = Pick<FindingGroup, "facts" | "severity" | "title" | "explanation" | "nextStep">;

function judge(
  kind: FindingKindId,
  g: { table: string; field: string | null; fieldType: string | null; count: number; records: number; inSetup: boolean },
  items: RawFinding[],
  computed: boolean,
  removed: Map<string, RemovedTable>,
  now: Date,
): Judged {
  const facts: string[] = [];
  switch (kind) {
    case "orphan_table": {
      const names: string[] = [];
      const dates = new Set<string>();
      for (const f of items) {
        const gone = f.tableId ? removed.get(f.tableId) : undefined;
        const name = gone?.label ?? f.tableId ?? "a table";
        names.push(name);
        if (gone) dates.add(day(gone.removedAt));
        const when = gone ? `removed ${day(gone.removedAt)}, ${plural(Math.floor((now.getTime() - Date.parse(gone.removedAt)) / 86_400_000), "day")} ago` : "removal date unknown";
        facts.push(`“${name}”: ${plural(countIn(f.detail), "record")} (${when}).`);
      }
      facts.push("Removing a table keeps its records on purpose, so undoing the removal brings the table back with them. Nothing shows them in the app.");
      const tables = plural(items.length, "removed table");
      const shown = names.length <= 4 ? names.map((n) => `“${n}”`).join(", ") : `${names.slice(0, 3).map((n) => `“${n}”`).join(", ")} and ${names.length - 3} more`;
      return {
        facts,
        severity: "fine",
        title: `${plural(g.records, "record")} kept from ${tables}`,
        explanation: `${shown} ${items.length === 1 ? "was" : "were"} taken out of this business’s setup${dates.size ? ` (${[...dates].join(", ")})` : ""}. Their records were kept on purpose so the removal can be undone, and nobody sees them in the app.`,
        nextStep: "Nothing to do. If those tables are gone for good, their records can be deleted to tidy up.",
      };
    }
    case "unused_file": {
      facts.push(`${plural(g.count, "uploaded file")} in the “${g.table}” folder that no record points to; each is over a day old.`);
      facts.push("Deleting a record, replacing a file, or an AI app uploading a picture it then doesn’t attach all leave the file in storage.");
      return {
        facts,
        severity: "fine",
        title: `${plural(g.count, "unused file")} in “${g.table}”`,
        explanation: `${g.count === 1 ? "A file was" : "Files were"} uploaded for ${g.table} but no record uses ${g.count === 1 ? "it" : "them"}: usually a picture that was replaced, uploaded twice, or belonged to a deleted record. ${g.count === 1 ? "It only takes" : "They only take"} a little storage.`,
        nextStep: "Nothing to do. They can be deleted to free storage.",
      };
    }
    case "bad_value": {
      const problem = items[0]?.detail ?? "";
      facts.push(`${plural(g.records, "record")} in “${g.table}” whose “${g.field}” value fails the field’s rule: “${problem}”.`);
      if (computed) {
        facts.push(`“${g.field}” is a ${g.fieldType} field: the app works its value out every time a record is read and ignores what is stored.`);
        facts.push("These values were stored before the field became calculated (changing a field into a calculated one now clears them).");
        return {
          facts,
          severity: "fine",
          title: `Old stored values in “${g.field}” (${g.table})`,
          explanation: `“${g.field}” is now calculated by the app, but ${plural(g.records, "record")} still carry a value from before. The app ignores it and shows the calculated one, so nothing looks wrong to the owner.`,
          nextStep: "Nothing to do. The old values can be cleared to tidy up.",
        };
      }
      if (/doesn.t exist|another business|of this business/.test(problem)) {
        facts.push("A link or file that points outside the record’s own data shows as empty or broken in the app.");
        return {
          facts,
          severity: "action",
          title: `Broken values in “${g.field}” (${g.table})`,
          explanation: `${plural(g.records, "record")} in ${g.table} point to something that isn’t there (${problem}). The owner sees an empty or broken value, and automations using it may skip.`,
          nextStep: `Open the records in ${g.table}, fix or clear “${g.field}”, and find which change wrote it.`,
        };
      }
      return {
        facts,
        severity: "check",
        title: `Values that don’t fit “${g.field}” (${g.table})`,
        explanation: `${plural(g.records, "record")} in ${g.table} hold a “${g.field}” value the field wouldn’t accept today (${problem}), usually because the field changed after the value was saved. The app may show it oddly or leave it out of filters.`,
        nextStep: `Check the records in ${g.table} and fix or clear “${g.field}”.`,
      };
    }
    case "duplicate": {
      facts.push(`${plural(g.count, "value")} in “${g.field}” (${g.table}) shared by ${g.records} records, though the field must be unique.`);
      return {
        facts,
        severity: "check",
        title: `Repeats in “${g.field}” (${g.table})`,
        explanation: `“${g.field}” should be different on every record, but ${g.records} records share ${g.count === 1 ? "a value" : `${g.count} values`}. That usually means the same ${g.table.toLowerCase()} was entered twice. New repeats are refused, so these are from before the rule or an import.`,
        nextStep: `Ask the owner to merge or correct the repeated ${g.table.toLowerCase()}.`,
      };
    }
    case "missing_file": {
      facts.push(`${plural(g.records, "record")} in “${g.table}” point to ${plural(g.count, "file")} in “${g.field}” that storage doesn’t have.`);
      return {
        facts,
        severity: "action",
        title: `Missing files in “${g.field}” (${g.table})`,
        explanation: `${plural(g.records, "record")} show a file or picture that can’t be opened, because the file is gone from storage. The owner or their customers see a broken file.`,
        nextStep: `Ask the owner to upload the files again, and check whether a delete or a failed upload removed them.`,
      };
    }
  }
}

/** One line for a business: its worst severity and how many groups. */
export function verdictOf(groups: Pick<FindingGroup, "severity">[]): Severity | null {
  return SEVERITY_ORDER.find((s) => groups.some((g) => g.severity === s)) ?? null;
}

/** Changes when the findings change (so a stored assessment knows it's out of date). */
export function groupsKey(groups: Pick<FindingGroup, "key" | "count" | "records">[]): string {
  return groups
    .map((g) => `${g.key}#${g.count}#${g.records}`)
    .sort()
    .join("\n");
}

// ---- The AI assessment ----

export interface AiGroup {
  key: string;
  severity: Severity;
  title: string;
  explanation: string;
  next_step: string;
}
export interface Assessment {
  by: "ai" | "rules";
  summary: string;
  groups: { key: string; severity: Severity; title: string; explanation: string; nextStep: string }[];
  model?: string;
  costUsd?: number;
  at: string;
}

export const ASSESS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "groups"],
  properties: {
    summary: { type: "string" },
    groups: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["key", "severity", "title", "explanation", "next_step"],
        properties: {
          key: { type: "string" },
          severity: { type: "string", enum: ["action", "check", "fine"] },
          title: { type: "string" },
          explanation: { type: "string" },
          next_step: { type: "string" },
        },
      },
    },
  },
} as const;

export const ASSESS_PROMPT = `You review the nightly data-integrity findings of one small business on Tailor Waves, a platform where small businesses run their records, website and bookings. Your reader is the platform's founder: not a database person. He needs to know, for each group of findings, whether it is a real problem, how serious it is, and what to do.

How the platform works (facts, trust them):
${(Object.entries(KIND_EXPLAINED) as [FindingKindId, string][]).map(([k, v]) => `- ${k}: ${v}`).join("\n")}
- Calculated fields (rollup, formula, derived status) are worked out whenever a record is read; any value stored in them is ignored.
- The check only reports. Nothing is changed automatically.

Each group comes with facts and a built-in judgement. Keep the built-in severity unless the facts clearly say otherwise, and say why if you change it.
Severity: "action" = owners or their customers see something broken or wrong now; "check" = data may be wrong and someone should look; "fine" = harmless leftovers or by design.

Write for each group (same key as given): a short title (under 70 characters), an explanation of 1-2 plain sentences (what it is, why it happened, whether anyone notices), and one next step (or "Nothing to do." with an optional tidy-up). No jargon: say "records", "fields", "files", never "orphan", "rollup", "JSONB" or ids.
Then a one-sentence summary for the whole business that starts with the verdict (for example "Nothing here needs action: ...").`;

/** What the model sees for one business: setup facts, counts and the built-in judgement. */
export function assessInput(business: { name: string; type?: string }, groups: FindingGroup[]): string {
  return JSON.stringify(
    {
      business: business.name,
      business_type: business.type ?? null,
      groups: groups.map((g) => ({
        key: g.key,
        check: g.kind,
        table: g.table,
        table_in_setup: g.inSetup,
        field: g.field,
        field_type: g.fieldType,
        findings: g.count,
        records: g.records,
        facts: g.facts,
        built_in: { severity: g.severity, title: g.title, explanation: g.explanation, next_step: g.nextStep },
      })),
    },
    null,
    1,
  );
}

const SEVERITIES = new Set<Severity>(["action", "check", "fine"]);

/** The model's answer laid over the built-in one: a group the model missed keeps the built-in text. */
export function mergeAssessment(groups: FindingGroup[], ai: unknown, meta: { model?: string; costUsd?: number; at: string }): Assessment {
  const answer = (ai && typeof ai === "object" ? ai : {}) as { summary?: unknown; groups?: unknown };
  const list = Array.isArray(answer.groups) ? (answer.groups as Partial<AiGroup>[]) : [];
  const byKey = new Map(list.filter((g) => typeof g?.key === "string").map((g) => [g.key as string, g]));
  const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  let used = 0;
  const merged = groups.map((g) => {
    const a = byKey.get(g.key);
    const severity = a && SEVERITIES.has(a.severity as Severity) ? (a.severity as Severity) : g.severity;
    const title = str(a?.title, 120);
    const explanation = str(a?.explanation, 600);
    const nextStep = str(a?.next_step, 300);
    if (title && explanation && nextStep) used += 1;
    return { key: g.key, severity, title: title ?? g.title, explanation: explanation ?? g.explanation, nextStep: nextStep ?? g.nextStep };
  });
  const summary = str(answer.summary, 400);
  if (!used || !summary) return rulesAssessment(groups, meta.at);
  return { by: "ai", summary, groups: merged.sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity)), model: meta.model, costUsd: meta.costUsd, at: meta.at };
}

/** The built-in assessment, when there's no model (or it didn't answer). */
export function rulesAssessment(groups: FindingGroup[], at: string): Assessment {
  const v = verdictOf(groups);
  const n = (s: Severity) => groups.filter((g) => g.severity === s).length;
  const summary =
    v === "action"
      ? `${plural(n("action"), "thing needs", "things need")} action; the owner or their customers see something broken.`
      : v === "check"
        ? `Nothing is broken, but ${plural(n("check"), "thing is", "things are")} worth a look.`
        : "Nothing here needs action: these are harmless leftovers.";
  return { by: "rules", summary, groups: groups.map((g) => ({ key: g.key, severity: g.severity, title: g.title, explanation: g.explanation, nextStep: g.nextStep })), at };
}
