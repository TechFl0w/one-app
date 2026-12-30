import type { Block, Blueprint, Field, Table } from "@/schema/blueprint";

/**
 * Time clock (pure parts): a "clock" block lists the people who work in the shop, each with one
 * tap to clock in or out. Clocking in adds a time entry (who, when, and the job if one is picked);
 * clocking out fills its end. A page with this block on a phone or a shop tablet is the punch
 * clock; a calendar of the same entries in day view is "what was done on any day".
 *
 * The block's source is the time entries table. Its fields are found by what they are, or named in
 * options { person, start, end, job, active }: person = the link to the people, start/end = the two
 * date-times, job = an optional link to what they worked on, active = a checkbox on the people
 * ("Works here") so people who left don't show.
 */

type Link = Extract<Field, { type: "link" }>;

export interface ClockSpec {
  table: Table;
  person: Link;
  people: Table;
  start: Field;
  end: Field;
  job?: Link;
  jobs?: Table;
  active?: Field;
}

const isLink = (f: Field | undefined): f is Link => f?.type === "link";
const isTime = (f: Field | undefined) => f?.type === "datetime";
const str = (v: unknown) => (typeof v === "string" ? v : undefined);

/** The fields a clock block works with, or why it can't work. */
export function clockSpec(bp: Blueprint, block: Pick<Block, "source" | "options">): ClockSpec | string {
  const table = bp.tables.find((t) => t.id === block.source?.table);
  if (!table) return "Pick the table the clock writes hours to.";
  const o = block.options ?? {};
  const byId = (id: unknown) => table.fields.find((f) => f.id === str(id));
  const times = table.fields.filter(isTime);
  const start = byId(o.start) ?? times.find((f) => /\b(in|start|from)\b/i.test(f.label)) ?? times[0];
  const end = byId(o.end) ?? times.find((f) => f !== start && /\b(out|end|to|until)\b/i.test(f.label)) ?? times.find((f) => f !== start);
  if (!start || !end || !isTime(start) || !isTime(end) || start === end) return `${table.label} needs two date-and-time fields: when someone clocks in and when they clock out.`;
  const links = table.fields.filter(isLink).filter((f) => !f.multiple);
  const person = (isLink(byId(o.person)) ? byId(o.person) : undefined) as Link | undefined ?? links.find((f) => /\b(who|tech|technician|staff|person|worker|employee|mechanic|crew)\b/i.test(f.label)) ?? links[0];
  if (!person) return `${table.label} needs a link to the people who clock in.`;
  const people = bp.tables.find((t) => t.id === person.to);
  if (!people) return `${table.label} links to people that no longer exist.`;
  const job = (isLink(byId(o.job)) ? byId(o.job) : links.find((f) => f !== person)) as Link | undefined;
  const jobs = job ? bp.tables.find((t) => t.id === job.to) : undefined;
  const activeId = str(o.active);
  const active = people.fields.find((f) => f.type === "checkbox" && (activeId ? f.id === activeId : /\b(works here|active|current|employed)\b/i.test(f.label)));
  return { table, person, people, start, end, ...(job && jobs ? { job, jobs } : {}), ...(active ? { active } : {}) };
}

export interface ClockRow {
  id: string;
  label: string;
  /** Clocked in now: the open entry, since when, and the job it's on. */
  open?: { entryId: string; since: string; job?: { id: string; label: string } };
}

type Entry = { id: string; data: Record<string, unknown> };

/** Each person and whether they're in: their newest entry with a start and no end. */
export function clockRows(spec: ClockSpec, people: { id: string; label: string }[], openEntries: Entry[], jobLabels: Record<string, string> = {}): ClockRow[] {
  const newest = new Map<string, Entry>();
  for (const e of openEntries) {
    const who = str(e.data[spec.person.id]);
    const since = str(e.data[spec.start.id]);
    if (!who || !since || e.data[spec.end.id]) continue;
    const had = newest.get(who);
    if (!had || String(had.data[spec.start.id]) < since) newest.set(who, e);
  }
  return people.map((p) => {
    const e = newest.get(p.id);
    if (!e) return { id: p.id, label: p.label };
    const jobId = spec.job ? str(e.data[spec.job.id]) : undefined;
    return { id: p.id, label: p.label, open: { entryId: e.id, since: String(e.data[spec.start.id]), ...(jobId ? { job: { id: jobId, label: jobLabels[jobId] ?? "a job" } } : {}) } };
  });
}

/** "2 h 05 min", "35 min": time on the clock so far. */
export function workedText(sinceIso: string, now: Date): string {
  const mins = Math.max(0, Math.floor((now.getTime() - Date.parse(sinceIso)) / 60_000));
  if (!Number.isFinite(mins)) return "";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`;
}

/** The values a clock-in writes: who, now, and the job if one was picked. */
export function clockInValues(spec: ClockSpec, personId: string, now: Date, jobId?: string): Record<string, unknown> {
  return { [spec.person.id]: personId, [spec.start.id]: now.toISOString(), ...(spec.job && jobId ? { [spec.job.id]: jobId } : {}) };
}

/** The values a clock-out writes on the open entry. */
export const clockOutValues = (spec: ClockSpec, now: Date): Record<string, unknown> => ({ [spec.end.id]: now.toISOString() });
