import type { Blueprint, Field, Table } from "@/schema/blueprint";
import type { RecordRow } from "@/schema/records";
import { recordLabel } from "./blockData";

/**
 * The customer portal (/c/<token>): one private link per customer record where they see their
 * units, open and past work, approve or decline proposed work, pay what they owe and ask for
 * service. Nothing is configured: the plan is read from the setup (which table is the customer,
 * which table holds their work, which holds its lines…), so every shop that has customers and
 * work gets it, whatever the tables are called.
 */

export interface PortalPlan {
  customers: { table: string; name?: string; email?: string };
  /** Things the customer owns that work is done on (trucks, units, pets, properties). */
  units?: { table: string; via: string };
  /** The shop's jobs / visits / work orders for the customer. */
  work?: {
    table: string;
    viaCustomer?: string;
    viaUnit?: string;
    title?: string;
    stage?: string;
    /** Option a customer's own request starts in (Booked, Requested, New…). */
    requestStage?: string;
    /** Where the customer's words go (Reported issue, Concern…). */
    concern?: string;
    balance?: string;
    /** What the job came to, what's been paid on it, and its date (for history and billing). */
    total?: string;
    paid?: string;
    date?: string;
  };
  /** Lines of the work the customer approves or declines (parts and labour on a quote). */
  lines?: { table: string; via: string; approval: string; approved: string; declined: string; description?: string; qty?: string; price?: string; total?: string };
  /** Where a payment made from the portal is recorded against the work. */
  pay?: { table: string; via: string; amount: string; date?: string; title?: string; method?: string; card?: string };
  /** Quotes and invoices (blueprint.documents) addressed to this customer. */
  documents: string[];
}

const STAFF = /\b(team|staff|employees?|technicians?|techs?|mechanics?|stylists?|crew|workers?|users?|members?)\b/i;
const CUSTOMERS = /\b(customers?|clients?|fleets?|accounts?|owners?|patients?|guests?|tenants?)\b/i;
const CLOSED = /\b(collected|closed|done|complete(d)?|cancell?ed|picked up|delivered|finished|archived|paid out)\b/i;
const REQUEST = /\b(requested|request|new|booked|pending|enquiry|inquiry|received)\b/i;
const CONCERN = /\b(issue|concern|problem|complaint|symptom|request|describe|description|reported|fault)\b/i;
const PRIVATE = /\b(notes?|internal|private|cost|margin|profit|wage|pay rate|commission|secret|code)\b/i;
const BALANCE = /\b(balance|owing|owed|owes|due|outstanding|to pay)\b/i;
const QUOTE = /\b(quote|quoted|estimate|estimated|proposed)\b/i;
const PAID = /\b(paid|received|collected)\b/i;
const TOTAL = /\b(total|charged?|invoiced?|amount|price|bill(ed)?)\b/i;
const LATER = /\b(promised|due|deadline|invoiced|next|follow.?up|reminder|expires?)\b/i;

const links = (t: Table) => t.fields.filter((f): f is Extract<Field, { type: "link" }> => f.type === "link");
const hasApproval = (f: Field) =>
  (f.type === "status" || f.type === "choice") && !f.derive && f.options.some((o) => /^approved?$/i.test(o.label)) && f.options.some((o) => /^declined?$/i.test(o.label));
const isMoneyish = (f: Field) => f.type === "money" || ((f.type === "formula" || f.type === "rollup") && f.format === "money");

/** Works out the portal from the setup, or null when the business has no customers with work. */
export function portalPlan(bp: Blueprint): PortalPlan | null {
  const tables = bp.tables;
  const incoming = (id: string) => tables.flatMap((t) => (t.id === id ? [] : links(t).filter((f) => f.to === id).map((f) => ({ t, f }))));

  // The customer: a table of people (email or phone) that other tables link to, not the staff.
  const docCustomer = (bp.documents ?? [])
    .map((d) => tables.find((t) => t.id === d.table)?.fields.find((f) => f.id === d.customer))
    .find((f): f is Extract<Field, { type: "link" }> => f?.type === "link")?.to;
  const scored = tables
    .filter((t) => t.staffAccess !== "hidden" && !STAFF.test(t.label) && t.fields.some((f) => f.type === "email" || f.type === "phone"))
    .map((t) => {
      const inc = incoming(t.id);
      const named = inc.filter(({ f }) => CUSTOMERS.test(f.label)).length;
      return { t, inc: inc.length, score: inc.length + 2 * named + (CUSTOMERS.test(t.label) ? 2 : 0) + (t.id === docCustomer ? 5 : 0) };
    })
    .filter((x) => x.inc > 0)
    .sort((a, b) => b.score - a.score);
  const customer = scored[0]?.t;
  if (!customer) return null;
  const email = customer.fields.find((f) => f.type === "email" && !f.sensitive)?.id;
  const nameField = customer.fields.find((f) => f.id === customer.primaryField) ?? customer.fields.find((f) => f.type === "text");

  // Tables that belong to the customer (link straight to them).
  const children = tables.filter((t) => t.id !== customer.id && t.staffAccess !== "hidden" && links(t).some((f) => f.to === customer.id && !f.staffHidden));
  const viaTo = (t: Table, to: string) => links(t).find((f) => f.to === to && !f.staffHidden)?.id;

  // Their work: the child with a stage that the most other tables hang off (lines, payments…).
  const workTable = children
    .filter((t) => t.fields.some((f) => (f.type === "status" || f.type === "choice") && !f.derive))
    .map((t) => ({ t, score: incoming(t.id).length + (t.fields.some((f) => f.type === "date" || f.type === "datetime") ? 1 : 0) + (t.fields.some((f) => f.type === "long_text") ? 1 : 0) }))
    .sort((a, b) => b.score - a.score)[0]?.t;

  // Their units: another child that the work points at (a job's truck).
  const unitTable = children.find((t) => t.id !== workTable?.id && !!workTable && !!viaTo(workTable, t.id));

  const plan: PortalPlan = {
    customers: { table: customer.id, ...(nameField ? { name: nameField.id } : {}), ...(email ? { email } : {}) },
    documents: (bp.documents ?? []).filter((d) => {
      const f = tables.find((t) => t.id === d.table)?.fields.find((x) => x.id === d.customer);
      return f?.type === "link" && f.to === customer.id;
    }).map((d) => d.id),
  };
  if (unitTable) plan.units = { table: unitTable.id, via: viaTo(unitTable, customer.id)! };

  if (workTable) {
    const stage = workTable.fields.find((f): f is Extract<Field, { type: "status" | "choice" }> => (f.type === "status" || f.type === "choice") && !f.derive && !f.multiple && !hasApproval(f));
    const longs = workTable.fields.filter((f) => f.type === "long_text" && !f.sensitive && !f.staffHidden);
    const concern = longs.find((f) => CONCERN.test(f.label) && !PRIVATE.test(f.label)) ?? longs.find((f) => !PRIVATE.test(f.label));
    const title = workTable.fields.find((f) => f.id === workTable.primaryField && f.type === "text") ?? workTable.fields.find((f) => f.type === "text");
    const balance = workTable.fields.find((f) => isMoneyish(f) && BALANCE.test(f.label) && !f.staffHidden);
    const moneys = workTable.fields.filter((f) => isMoneyish(f) && !f.staffHidden && !f.sensitive && !PRIVATE.test(f.label) && f.id !== balance?.id);
    const paid = moneys.find((f) => PAID.test(f.label) && !/\bunpaid\b/i.test(f.label));
    const totals = moneys.filter((f) => f.id !== paid?.id && !QUOTE.test(f.label));
    const total = totals.find((f) => /\bapproved\b/i.test(f.label) && TOTAL.test(f.label)) ?? totals.find((f) => TOTAL.test(f.label)) ?? totals[0];
    const dates = workTable.fields.filter((f) => (f.type === "date" || f.type === "datetime") && !f.staffHidden && !f.sensitive);
    const date = dates.find((f) => !LATER.test(f.label)) ?? dates[0];
    plan.work = {
      table: workTable.id,
      ...(viaTo(workTable, customer.id) ? { viaCustomer: viaTo(workTable, customer.id) } : {}),
      ...(unitTable && viaTo(workTable, unitTable.id) ? { viaUnit: viaTo(workTable, unitTable.id) } : {}),
      ...(title ? { title: title.id } : {}),
      ...(stage ? { stage: stage.id, requestStage: (stage.options.find((o) => REQUEST.test(o.label)) ?? stage.options[0]).id } : {}),
      ...(concern ? { concern: concern.id } : {}),
      ...(balance ? { balance: balance.id } : {}),
      ...(total ? { total: total.id } : {}),
      ...(paid ? { paid: paid.id } : {}),
      ...(date ? { date: date.id } : {}),
    };

    for (const t of tables) {
      if (t.id === workTable.id || t.staffAccess === "hidden") continue;
      const via = viaTo(t, workTable.id);
      if (!via) continue;
      const approval = t.fields.find(hasApproval) as Extract<Field, { type: "status" | "choice" }> | undefined;
      if (approval && !plan.lines) {
        const money = t.fields.filter((f) => isMoneyish(f) && !f.staffHidden && !PRIVATE.test(f.label));
        plan.lines = {
          table: t.id,
          via,
          approval: approval.id,
          approved: approval.options.find((o) => /^approved?$/i.test(o.label))!.id,
          declined: approval.options.find((o) => /^declined?$/i.test(o.label))!.id,
          ...pick("description", t.fields.find((f) => f.id === t.primaryField && f.type === "text") ?? t.fields.find((f) => f.type === "text")),
          ...pick("qty", t.fields.find((f) => f.type === "number")),
          ...pick("price", money.find((f) => f.type === "money")),
          ...pick("total", money.find((f) => f.type !== "money") ?? money.filter((f) => f.type === "money")[1]),
        };
        continue;
      }
      const amount = t.fields.find((f) => f.type === "money" && !f.staffHidden);
      if (!approval && amount && !plan.pay && !t.fields.some((f) => f.type === "link" && f.id !== via && f.to !== customer.id && /part|stock|item|product/i.test(f.label))) {
        const method = t.fields.find((f): f is Extract<Field, { type: "choice" | "status" }> => (f.type === "choice" || f.type === "status") && /method|how/i.test(f.label));
        const card = method?.options.find((o) => /card|online|stripe|credit/i.test(o.label));
        plan.pay = {
          table: t.id,
          via,
          amount: amount.id,
          ...pick("date", t.fields.find((f) => f.type === "date")),
          ...pick("title", t.fields.find((f) => f.id === t.primaryField && f.type === "text") ?? t.fields.find((f) => f.type === "text")),
          ...(method ? { method: method.id } : {}),
          ...(card ? { card: card.id } : {}),
        };
      }
    }
  }
  if (!plan.units && !plan.work && !plan.documents.length) return null;
  return plan;
}

function pick<K extends string>(key: K, f: Field | undefined): Partial<Record<K, string>> {
  return f ? ({ [key]: f.id } as Record<K, string>) : {};
}

/**
 * The fields a customer may see on a record: plain facts (names, dates, stages, amounts) and the
 * link to their own unit. Never notes, files, costs, staff, private or owner-only fields, or
 * links into the shop's own lists (technician, bay, parts).
 */
export function portalFields(table: Table, opts: { skip?: string[]; linkOk?: string[] } = {}): Field[] {
  return table.fields.filter((f) => {
    if (opts.skip?.includes(f.id) || f.sensitive || f.staffHidden || PRIVATE.test(f.label)) return false;
    if (f.type === "link") return !!opts.linkOk?.includes(f.to);
    return ["text", "number", "date", "datetime", "status", "choice", "money", "formula", "rollup", "checkbox"].includes(f.type);
  });
}

export interface PortalFact {
  field: Field;
  value: unknown;
}

export interface PortalItem {
  id: string;
  title: string;
  stage?: { label: string; color?: string };
  facts: PortalFact[];
}

export interface PortalLine {
  id: string;
  description: string;
  qty?: number;
  price?: number;
  total?: number;
  state: "pending" | "approved" | "declined";
}

export interface PortalPayment {
  id: string;
  workId: string;
  amount: number;
  date?: string;
  method?: string;
}

export interface PortalWork extends PortalItem {
  unit?: string;
  unitId?: string;
  open: boolean;
  concern?: string;
  lines: PortalLine[];
  balance?: number;
  total?: number;
  paid?: number;
  /** The job's date (drop-off, visit…): an ISO date, or a date and time. */
  date?: string;
  payments: PortalPayment[];
}

export interface PortalBilling {
  /** What the work came to (approved work only). */
  billed: number;
  paid: number;
  owing: number;
  /** Jobs that still have money owing, oldest first. */
  owingWork: PortalWork[];
  payments: (PortalPayment & { work: string; unit?: string })[];
}

export interface PortalView {
  customer: { id: string; name: string; email?: string };
  units: { label: string; items: PortalItem[] } | null;
  work: { label: string; open: PortalWork[]; past: PortalWork[] } | null;
  /** Units the customer can pick when asking for service. */
  canRequest: boolean;
  /** Whether jobs carry money (totals, balances or payments), so a billing overview makes sense. */
  hasBilling: boolean;
}

/** Reads a table's records that link to `id` through `via` (newest first). */
export type ListBy = (table: string, via: string, ids: string[]) => Promise<RecordRow[]>;

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** Everything the customer sees, from their own records only. */
export async function loadPortal(bp: Blueprint, plan: PortalPlan, customer: RecordRow, listBy: ListBy): Promise<PortalView> {
  const t = (id: string) => bp.tables.find((x) => x.id === id)!;
  const custTable = t(plan.customers.table);
  const email = plan.customers.email ? customer.data[plan.customers.email] : undefined;
  const view: PortalView = {
    customer: { id: customer.id, name: recordLabel(custTable, customer), ...(typeof email === "string" && email ? { email } : {}) },
    units: null,
    work: null,
    canRequest: !!plan.work?.viaCustomer,
    hasBilling: !!(plan.work && (plan.work.total || plan.work.balance || plan.pay)),
  };

  const unitLabels: Record<string, string> = {};
  if (plan.units) {
    const ut = t(plan.units.table);
    const rows = await listBy(ut.id, plan.units.via, [customer.id]);
    const fields = portalFields(ut, { skip: [plan.units.via, ut.primaryField ?? ""] });
    view.units = {
      label: ut.label,
      items: rows.map((r) => {
        unitLabels[r.id] = recordLabel(ut, r);
        return { id: r.id, title: unitLabels[r.id], ...stageOf(ut, r), facts: facts(fields, r) };
      }),
    };
  }

  if (plan.work) {
    const w = plan.work;
    const wt = t(w.table);
    const byCustomer = w.viaCustomer ? await listBy(wt.id, w.viaCustomer, [customer.id]) : [];
    // Work on their units that wasn't linked to them directly (still theirs).
    const unitIds = Object.keys(unitLabels);
    const byUnit = w.viaUnit && unitIds.length ? await listBy(wt.id, w.viaUnit, unitIds) : [];
    const seen = new Set<string>();
    const rows = [...byCustomer, ...byUnit].filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
    const lines = plan.lines && rows.length ? await listBy(plan.lines.table, plan.lines.via, rows.map((r) => r.id)) : [];
    const pays = plan.pay && rows.length ? await listBy(plan.pay.table, plan.pay.via, rows.map((r) => r.id)) : [];
    const stageField = w.stage ? wt.fields.find((f) => f.id === w.stage) : undefined;
    const lastStage = stageField && "options" in stageField ? stageField.options[stageField.options.length - 1]?.id : undefined;
    const fields = portalFields(wt, {
      skip: [w.viaCustomer ?? "", w.viaUnit ?? "", w.title ?? "", w.stage ?? "", w.concern ?? "", w.balance ?? "", w.total ?? "", w.paid ?? "", w.date ?? ""],
    });
    const payTable = plan.pay ? t(plan.pay.table) : undefined;
    const items: PortalWork[] = rows.map((r) => {
      const stage = stageField && "options" in stageField ? stageField.options.find((o) => o.id === r.data[stageField.id]) : undefined;
      const unitId = w.viaUnit ? r.data[w.viaUnit] : undefined;
      const concern = w.concern ? r.data[w.concern] : undefined;
      const mine = plan.lines ? lines.filter((l) => l.data[plan.lines!.via] === r.id) : [];
      return {
        id: r.id,
        title: recordLabel(wt, r),
        ...(stage ? { stage: { label: stage.label, ...(stage.color ? { color: stage.color } : {}) } } : {}),
        ...(typeof unitId === "string" && unitLabels[unitId] ? { unit: unitLabels[unitId] } : {}),
        ...(typeof concern === "string" && concern ? { concern } : {}),
        open: !stage || !(stage.id === lastStage || CLOSED.test(stage.label)),
        facts: facts(fields, r),
        lines: mine.map((l) => lineOf(plan.lines!, t(plan.lines!.table), l)),
        ...(w.balance && num(r.data[w.balance]) !== undefined ? { balance: num(r.data[w.balance]) } : {}),
        ...(w.total && num(r.data[w.total]) !== undefined ? { total: num(r.data[w.total]) } : {}),
        ...(w.paid && num(r.data[w.paid]) !== undefined ? { paid: num(r.data[w.paid]) } : {}),
        ...(typeof unitId === "string" && unitLabels[unitId] ? { unitId } : {}),
        ...(w.date && typeof r.data[w.date] === "string" && r.data[w.date] ? { date: r.data[w.date] as string } : {}),
        payments: plan.pay && payTable ? pays.filter((p) => p.data[plan.pay!.via] === r.id).map((p) => paymentOf(plan.pay!, payTable, p, r.id)) : [],
      };
    });
    // Newest first by the job's own date (a job with no date sorts by when it was made).
    const when = (x: PortalWork, r?: RecordRow) => x.date ?? r?.createdAt ?? "";
    const made = Object.fromEntries(rows.map((r) => [r.id, r]));
    items.sort((a, b) => when(b, made[b.id]).localeCompare(when(a, made[a.id])));
    view.work = { label: wt.label, open: items.filter((i) => i.open), past: items.filter((i) => !i.open) };
  }
  return view;
}

function lineOf(p: NonNullable<PortalPlan["lines"]>, table: Table, r: RecordRow): PortalLine {
  const v = r.data[p.approval];
  return {
    id: r.id,
    description: p.description ? String(r.data[p.description] ?? "") || recordLabel(table, r) : recordLabel(table, r),
    ...(p.qty && num(r.data[p.qty]) !== undefined ? { qty: num(r.data[p.qty]) } : {}),
    ...(p.price && num(r.data[p.price]) !== undefined ? { price: num(r.data[p.price]) } : {}),
    ...(p.total && num(r.data[p.total]) !== undefined ? { total: num(r.data[p.total]) } : {}),
    state: v === p.approved ? "approved" : v === p.declined ? "declined" : "pending",
  };
}

function paymentOf(p: NonNullable<PortalPlan["pay"]>, table: Table, r: RecordRow, workId: string): PortalPayment {
  const m = p.method ? table.fields.find((f) => f.id === p.method) : undefined;
  const method = m && "options" in m ? m.options.find((o) => o.id === r.data[m.id])?.label : undefined;
  const d = p.date ? r.data[p.date] : undefined;
  return { id: r.id, workId, amount: num(r.data[p.amount]) ?? 0, ...(typeof d === "string" && d ? { date: d } : {}), ...(method ? { method } : {}) };
}

/**
 * The money side of a set of jobs (the whole account, or one unit): what the approved work came
 * to, what's been paid, what's still owing and on which jobs, and every payment.
 */
export function billingOf(work: PortalWork[]): PortalBilling {
  const sum = (xs: number[]) => Math.round(xs.reduce((s, x) => s + x, 0) * 100) / 100;
  const paidOn = (w: PortalWork) => w.paid ?? sum(w.payments.map((p) => p.amount));
  const owingOn = (w: PortalWork) => (w.balance !== undefined ? Math.max(0, w.balance) : Math.max(0, (w.total ?? 0) - paidOn(w)));
  return {
    billed: sum(work.map((w) => w.total ?? 0)),
    paid: sum(work.map(paidOn)),
    owing: sum(work.map(owingOn)),
    owingWork: work.filter((w) => owingOn(w) > 0).sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "")),
    payments: work
      .flatMap((w) => w.payments.map((p) => ({ ...p, work: w.title, ...(w.unit ? { unit: w.unit } : {}) })))
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")),
  };
}

function stageOf(table: Table, r: RecordRow): Pick<PortalItem, "stage"> {
  const f = table.fields.find((x): x is Extract<Field, { type: "status" | "choice" }> => x.type === "status" && !PRIVATE.test(x.label));
  const o = f?.options.find((x) => x.id === r.data[f.id]);
  return o && !/^(not set|none)$/i.test(o.label) ? { stage: { label: o.label, ...(o.color ? { color: o.color } : {}) } } : {};
}

function facts(fields: Field[], r: RecordRow): PortalFact[] {
  return fields.flatMap((field) => {
    const value = r.data[field.id];
    if (value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length)) return [];
    // Nothing to say yet: $0 totals and "No charges" on a job that hasn't started.
    if (value === 0 && (field.type === "money" || ((field.type === "formula" || field.type === "rollup") && field.format === "money"))) return [];
    if ((field.type === "status" || field.type === "choice") && /^no charges?$/i.test(field.options.find((o) => o.id === value)?.label ?? "")) return [];
    // A rollup of a link (a bay's current job) would show as a bare id here: leave it out.
    if (typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(value)) return [];
    if (field.type === "status" && field.derive && /^(not set|none)$/i.test(field.options.find((o) => o.id === value)?.label ?? "")) return [];
    return [{ field, value }];
  });
}

/** A request from the portal becomes a job: their words, their unit, the stage requests start in. */
export function requestRecord(plan: PortalPlan, customerId: string, input: { unit?: string; text: string }): Record<string, unknown> {
  const w = plan.work!;
  const text = input.text.trim();
  // The first sentence as the job's name (the whole text goes in the issue field).
  const sentence = text.split(/(?<=[.!?])\s|\n/)[0].replace(/[.!?]+$/, "").trim();
  const title = sentence.length > 60 ? `${sentence.slice(0, 57).replace(/\s+\S*$/, "")}…` : sentence;
  return {
    ...(w.title ? { [w.title]: title || "Service request" } : {}),
    ...(w.viaCustomer ? { [w.viaCustomer]: customerId } : {}),
    ...(w.viaUnit && input.unit ? { [w.viaUnit]: input.unit } : {}),
    ...(w.concern ? { [w.concern]: text } : {}),
    ...(w.stage && w.requestStage ? { [w.stage]: w.requestStage } : {}),
  };
}

/** The payment record for money paid on a job from the portal. */
export function portalPaymentRecord(plan: PortalPlan, workId: string, amount: number, today: string): Record<string, unknown> {
  const p = plan.pay!;
  return {
    [p.via]: workId,
    [p.amount]: amount,
    ...(p.date ? { [p.date]: today } : {}),
    ...(p.title ? { [p.title]: "Paid online" } : {}),
    ...(p.method && p.card ? { [p.method]: p.card } : {}),
  };
}
