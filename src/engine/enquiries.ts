import type { Blueprint, Field, Table } from "@/schema/blueprint";
import type { Operation } from "@/schema/changeSet";
import { COLORS, datetime, email, link, longText, phone, text } from "@/templates/kit";

/**
 * The Enquiries inbox: every website form, quote request and contact message lands here as one
 * record, whatever the business does. It is an ordinary blueprint table (added by a change set the
 * first time it's needed), so it has history, search and record pages like any other.
 */

export const ENQUIRY_TABLE = "tbl_enquiry_inbox";

export const EQ = {
  name: "fld_eq_name",
  email: "fld_eq_email",
  phone: "fld_eq_phone",
  message: "fld_eq_message",
  service: "fld_eq_service",
  address: "fld_eq_address",
  details: "fld_eq_details",
  from: "fld_eq_from",
  status: "fld_eq_status",
  received: "fld_eq_received",
  client: "fld_eq_client",
} as const;

export const ENQUIRY_STATUSES = [
  { id: "opt_eq_new", label: "New", color: COLORS.BLUE },
  { id: "opt_eq_replied", label: "Replied", color: COLORS.AMBER },
  { id: "opt_eq_quoted", label: "Quoted", color: COLORS.AMBER },
  { id: "opt_eq_booked", label: "Booked", color: COLORS.GREEN },
  { id: "opt_eq_won", label: "Won", color: COLORS.GREEN },
  { id: "opt_eq_lost", label: "Lost", color: COLORS.GREY },
] as const;
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number]["id"];
export const NEW_ENQUIRY: EnquiryStatus = "opt_eq_new";
export const isEnquiryStatus = (v: unknown): v is EnquiryStatus => ENQUIRY_STATUSES.some((s) => s.id === v);

const isInbox = (t: Pick<Table, "id">) => t.id === ENQUIRY_TABLE;

/**
 * The business's own people table, where an enquiry's person becomes a client: the booking
 * clients table, else a table called clients or customers (never leads or the inbox itself).
 */
export function enquiryClientTable(bp: Pick<Blueprint, "tables" | "scheduling">): Table | undefined {
  const own = bp.scheduling ? bp.tables.find((t) => t.id === bp.scheduling!.clients.table && !isInbox(t)) : undefined;
  return own ?? bp.tables.find((t) => !isInbox(t) && /client|customer/i.test(t.label) && !/lead|enquir|inquir/i.test(t.label));
}

/** Where a client's name, email and phone are, by field type (the title field first for the name). */
export function clientFields(t: Table): { name?: string; email?: string; phone?: string } {
  const name = t.fields.find((f) => f.id === t.primaryField && f.type === "text") ?? t.fields.find((f) => f.type === "text");
  return { name: name?.id, email: t.fields.find((f) => f.type === "email")?.id, phone: t.fields.find((f) => f.type === "phone")?.id };
}

function clientLink(clientTable: string): Field {
  return link(EQ.client, "Client", clientTable);
}

/** The Enquiries table, with a link to the client table when the business has one. */
export function enquiryTable(bp: Pick<Blueprint, "tables" | "scheduling">): Table {
  const client = enquiryClientTable(bp);
  return {
    id: ENQUIRY_TABLE,
    label: "Enquiries",
    primaryField: EQ.name,
    fields: [
      text(EQ.name, "Name", true),
      email(EQ.email, "Email"),
      phone(EQ.phone, "Phone"),
      longText(EQ.message, "Message"),
      text(EQ.service, "Service"),
      text(EQ.address, "Address"),
      longText(EQ.details, "More details"),
      text(EQ.from, "Came from"),
      { id: EQ.status, label: "Status", type: "status", options: ENQUIRY_STATUSES.map((o) => ({ ...o })) },
      datetime(EQ.received, "Received"),
      ...(client ? [clientLink(client.id)] : []),
    ],
  };
}

/**
 * The change-set ops that give a business its Enquiries inbox: the table when it's missing, or
 * the client link when a client table turned up later. Empty when nothing is needed, so it's
 * safe to call on every visit. Never re-adds an existing table (adding a table clears its records).
 */
export function enquiryTableOps(bp: Pick<Blueprint, "tables" | "scheduling">): Operation[] {
  const existing = bp.tables.find(isInbox);
  if (!existing) return [{ op: "addTable", table: enquiryTable(bp) }];
  const client = enquiryClientTable(bp);
  if (client && !existing.fields.some((f) => f.id === EQ.client)) return [{ op: "addField", tableId: ENQUIRY_TABLE, field: clientLink(client.id) }];
  return [];
}

export interface EnquiryInput {
  name: string;
  email?: string;
  phone?: string;
  message?: string;
  service?: string;
  address?: string;
  details?: string;
  from?: string;
  clientId?: string;
}

const clip = (v: string | undefined, max: number) => (v ?? "").trim().slice(0, max);

/** A new enquiry's values, keyed by field id: status New, received now. Empty values are left out. */
export function enquiryValues(input: EnquiryInput, now: Date = new Date()): Record<string, unknown> {
  const out: Record<string, unknown> = { [EQ.name]: clip(input.name, 100) || "Someone", [EQ.status]: NEW_ENQUIRY, [EQ.received]: now.toISOString() };
  const put = (field: string, v: string | undefined, max: number) => {
    const s = clip(v, max);
    if (s) out[field] = s;
  };
  put(EQ.email, input.email, 200);
  put(EQ.phone, input.phone, 40);
  put(EQ.message, input.message, 2000);
  put(EQ.service, input.service, 200);
  put(EQ.address, input.address, 300);
  put(EQ.details, input.details, 4000);
  put(EQ.from, input.from, 300);
  if (input.clientId) out[EQ.client] = input.clientId;
  return out;
}

/** Extra form answers as "Label: value" lines (for the details field). */
export function detailsText(details: Record<string, unknown> | string | undefined): string {
  if (!details) return "";
  if (typeof details === "string") return details.trim().slice(0, 4000);
  return Object.entries(details)
    .filter(([k, v]) => k.trim() && (typeof v === "string" || typeof v === "number" || typeof v === "boolean") && String(v).trim())
    .slice(0, 30)
    .map(([k, v]) => `${k.trim().slice(0, 60)}: ${String(v).trim().slice(0, 500)}`)
    .join("\n")
    .slice(0, 4000);
}

/** "just now", "5 minutes ago", "3 hours ago", "yesterday", "4 days ago", "3 weeks ago", "2 months ago". */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const min = Math.max(0, Math.round((now.getTime() - t) / 60_000));
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"} ago`;
  if (min < 1) return "just now";
  if (min < 60) return plural(min, "minute");
  const h = Math.round(min / 60);
  if (h < 24) return plural(h, "hour");
  const d = Math.round(h / 24);
  if (d === 1) return "yesterday";
  if (d < 14) return plural(d, "day");
  if (d < 60) return plural(Math.round(d / 7), "week");
  return plural(Math.round(d / 30), "month");
}

/** A reply's subject line: "Your enquiry about Bathroom refit" / "Your enquiry to Maple Plumbing". */
export function replySubject(service: string | undefined, business: string): string {
  return service?.trim() ? `Your enquiry about ${service.trim()}` : `Your enquiry to ${business}`;
}
