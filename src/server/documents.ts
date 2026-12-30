import "server-only";
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Blueprint, DocumentDef } from "@/schema/blueprint";
import { createAdminClient } from "@/lib/supabase/admin";
import { tenantDb } from "@/lib/supabase/tenant";
import { acceptPatch, documentById, documentFor, loadDocument, makeInvoiceFromQuote, paymentRecord, type DocView } from "@/engine/documents";
import { supabaseOwnerBackend } from "./ownerBackend";
import { isoDate, localToday } from "@/engine/dates";
import { withComputed } from "@/engine/computed";
import { getCurrentBlueprint } from "./blueprints";
import { supabaseStore } from "./store";
import { createRecord, getRecord, updateRecord } from "./records";
import { createCheckout } from "./payments";
import { ensureEmailSettings, sendEmail } from "./email";
import { signPhotos } from "./site";

/**
 * Quotes and invoices on the server: private customer links (/d/<token>), accepting and paying
 * from them, sending, and turning an accepted quote into an invoice.
 */

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
const todayIn = (bp: Blueprint) => isoDate(localToday(new Date(), bp.business.timezone));

/** The customer link for a document (made once, then reused). Server only: the caller checked access. */
export async function ensureDocumentLink(admin: SupabaseClient, businessId: string, documentId: string, recordId: string): Promise<string> {
  const found = await admin.from("document_links").select("token").eq("business_id", businessId).eq("document_id", documentId).eq("record_id", recordId).maybeSingle();
  if (found.data?.token) return found.data.token as string;
  const token = randomBytes(24).toString("base64url");
  const ins = await admin.from("document_links").upsert({ token, business_id: businessId, document_id: documentId, record_id: recordId }, { onConflict: "business_id,document_id,record_id", ignoreDuplicates: true });
  if (ins.error) throw new Error(`Could not make the link: ${ins.error.message}`);
  const again = await admin.from("document_links").select("token").eq("business_id", businessId).eq("document_id", documentId).eq("record_id", recordId).single();
  return again.data!.token as string;
}

/** The customer link. `base` is the address the caller is on (staging, a preview, live); defaults to the app's address. */
export const documentUrl = (token: string, base?: string) => `${(base ?? appUrl()).replace(/\/$/, "")}/d/${token}`;

/** Where a quote or invoice opens: in Tailor Waves (for the owner) and the customer's private link. */
export async function documentLinks(supabase: SupabaseClient, businessId: string, tableId: string, recordId: string, base?: string): Promise<{ label: string; number?: string; in_app: string; customer_link: string; state: DocView["state"] }> {
  const bp = await getCurrentBlueprint(supabase, businessId);
  const def = documentFor(bp, tableId);
  if (!def) throw new Error("This isn’t a quote or invoice.");
  const store = withComputed(supabaseStore(supabase, businessId), bp);
  const [rec] = await store.getMany(tableId, [recordId]); // the caller can see it (RLS)
  if (!rec) throw new Error(`That ${def.label.toLowerCase()} wasn’t found.`);
  const view = await loadDocument(bp, def, rec, store, todayIn(bp));
  const token = await ensureDocumentLink(tenantDb(businessId), businessId, def.id, recordId);
  const root = (base ?? appUrl()).replace(/\/$/, "");
  return { label: def.label, number: view.number, in_app: `${root}/b/${businessId}/r/${tableId}/${recordId}`, customer_link: documentUrl(token, base), state: view.state };
}

/** The email a customer gets for a document (the same words for the preview and the send). */
function documentEmail(bp: Blueprint, def: DocumentDef, view: DocView, link: string) {
  const ask = def.kind === "quote" ? "You can read it and accept it here" : "You can view and pay it here";
  return {
    subject: `${def.label} ${view.number ?? ""} from ${bp.business.name}`.replace(/\s+/g, " "),
    text: `Hi ${view.customer.name.split(" ")[0]},\n\n${ask}:\n${link}\n\n${view.title ? `${view.title}\n` : ""}Total: ${new Intl.NumberFormat("en-CA", { style: "currency", currency: view.business.currency }).format(view.balance ?? view.total)}\n\nThank you,\n${bp.business.name}`,
  };
}

/**
 * What sending a document would do, for the owner to approve first: who gets it and the email's
 * words. Throws when it can't be emailed (no lines, no email address).
 */
export async function documentEmailPreview(supabase: SupabaseClient, businessId: string, tableId: string, recordId: string, base?: string): Promise<{ to: string; name: string; label: string; number?: string; subject: string; text: string; total: number; currency: string; already_sent?: string }> {
  const bp = await getCurrentBlueprint(supabase, businessId);
  const def = documentFor(bp, tableId);
  if (!def) throw new Error("This isn’t a quote or invoice.");
  const store = withComputed(supabaseStore(supabase, businessId), bp);
  const [rec] = await store.getMany(tableId, [recordId]);
  if (!rec) throw new Error(`That ${def.label.toLowerCase()} wasn’t found.`);
  const view = await loadDocument(bp, def, rec, store, todayIn(bp));
  if (!view.lines.length) throw new Error(`Add at least one line before sending the ${def.label.toLowerCase()}.`);
  if (!view.customer.email) throw new Error(`The ${def.label.toLowerCase()}’s client has no email address. Add one to the client, or give the owner the customer link to share another way.`);
  const token = await ensureDocumentLink(tenantDb(businessId), businessId, def.id, recordId);
  const mail = documentEmail(bp, def, view, documentUrl(token, base));
  return { to: view.customer.email, name: view.customer.name, label: def.label, number: view.number, ...mail, total: view.balance ?? view.total, currency: view.business.currency, ...(view.sent ? { already_sent: view.sent } : {}) };
}

/** What a customer link shows. Null when the link (or the document) is gone. */
export async function publicDocument(token: string, opts: { viewed?: boolean } = {}): Promise<{ view: DocView; def: DocumentDef; businessId: string; bp: Blueprint } | null> {
  if (!/^[A-Za-z0-9_-]{24,64}$/.test(token)) return null;
  const admin = createAdminClient("public");
  const { data: link } = await admin.from("document_links").select("business_id, document_id, record_id").eq("token", token).maybeSingle();
  if (!link) return null;
  // Found the business by the link's token; from here on everything is locked to it.
  const db = tenantDb(link.business_id, "public");
  const bp = await getCurrentBlueprint(db, link.business_id);
  const def = documentById(bp, link.document_id);
  if (!def) return null;
  const store = withComputed(supabaseStore(db, link.business_id), bp);
  const [rec] = await store.getMany(def.table, [link.record_id]);
  if (!rec) return null;
  if (opts.viewed) await db.from("document_links").update({ last_viewed_at: new Date().toISOString() }).eq("token", token);
  const view = await loadDocument(bp, def, rec, store, todayIn(bp));
  // The business's logo on the letterhead (a signed link to its private storage).
  const logo = opts.viewed && bp.business.logo ? (await signPhotos(link.business_id, [bp.business.logo.path]).catch(() => ({}) as Record<string, string>))[bp.business.logo.path] : undefined;
  return { view: logo ? { ...view, business: { ...view.business, logo } } : view, def, businessId: link.business_id, bp };
}

/** The customer accepts (with their name) or declines a quote from its link. */
export async function decideFromLink(token: string, decision: "accept" | "decline", name: string): Promise<DocView> {
  const doc = await publicDocument(token);
  if (!doc) throw new Error("This link no longer works.");
  if (!doc.view.canAccept) throw new Error(doc.view.state === "expired" ? "This quote has expired — ask for a new one." : "This quote can’t be changed anymore.");
  if (decision === "accept" && name.trim().length < 2) throw new Error("Type your name to accept.");
  await updateRecord(tenantDb(doc.businessId, "public"), doc.businessId, doc.def.table, doc.view.id, acceptPatch(doc.def, decision, name, todayIn(doc.bp)), { confirmed: true });
  return (await publicDocument(token))!.view;
}

/** A Stripe payment page for what's still owed on an invoice. */
export async function payFromLink(token: string): Promise<string> {
  const doc = await publicDocument(token);
  if (!doc) throw new Error("This link no longer works.");
  if (!doc.view.canPay) throw new Error(doc.view.state === "paid" ? "This invoice is already paid — thank you!" : "This invoice can’t be paid online.");
  const { url } = await createCheckout(tenantDb(doc.businessId, "public"), {
    kind: "payment",
    amount: Math.round((doc.view.balance ?? doc.view.total) * 100) / 100,
    currency: doc.view.business.currency,
    description: `${doc.view.label} ${doc.view.number ?? ""}`.trim(),
    businessId: doc.businessId,
    tableId: doc.def.table,
    recordId: doc.view.id,
    successUrl: `${documentUrl(token)}?paid=1`,
    cancelUrl: documentUrl(token),
    customerEmail: doc.view.customer.email,
  });
  return url;
}

/** A paid online payment for an invoice shows up as a payment record on it (balance updates). */
export async function recordDocumentPayment(admin: SupabaseClient, p: { business_id: string; table_id: string | null; record_id: string | null; amount: number | string }) {
  if (!p.table_id || !p.record_id) return;
  const bp = await getCurrentBlueprint(admin, p.business_id);
  const def = documentFor(bp, p.table_id);
  // Not an invoice: a job paid from the customer portal gets its payment record instead.
  if (!def?.pay) {
    await (await import("./portal")).recordPortalPayment(admin, bp, p);
    return;
  }
  const payTable = bp.tables.find((t) => t.id === def.pay!.table);
  if (!payTable) return;
  await createRecord(admin, p.business_id, payTable.id, paymentRecord(def, p.record_id, Number(p.amount), todayIn(bp), payTable));
}

/**
 * Sends a document: makes its link, marks it sent (first time), and emails the customer when
 * they have an email address. Returns the link so it can also be shared by hand.
 */
export async function sendDocument(supabase: SupabaseClient, businessId: string, tableId: string, recordId: string, opts: { base?: string } = {}): Promise<{ link: string; emailed: boolean; reason?: string }> {
  const bp = await getCurrentBlueprint(supabase, businessId);
  const def = documentFor(bp, tableId);
  if (!def) throw new Error("This isn’t a quote or invoice.");
  await getRecord(supabase, businessId, tableId, recordId, bp); // the caller can see it (RLS)
  const admin = tenantDb(businessId);
  const token = await ensureDocumentLink(admin, businessId, def.id, recordId);
  const store = withComputed(supabaseStore(supabase, businessId), bp);
  const [rec] = await store.getMany(tableId, [recordId]);
  const view = await loadDocument(bp, def, rec, store, todayIn(bp));
  if (!view.lines.length) throw new Error(`Add at least one line before sending the ${def.label.toLowerCase()}.`);
  const markSent = async () => {
    if (def.sent && !view.sent) await updateRecord(supabase, businessId, tableId, recordId, { [def.sent]: todayIn(bp) }, { confirmed: true });
  };
  const link = documentUrl(token, opts.base);
  if (!view.customer.email) {
    await markSent(); // the owner shares the link another way
    return { link, emailed: false, reason: "The customer has no email address — share the link another way." };
  }
  const settings = await ensureEmailSettings(admin, businessId, bp.business.name);
  const mail = documentEmail(bp, def, view, link);
  const r = await sendEmail(admin, settings, {
    to: view.customer.email,
    subject: mail.subject,
    text: mail.text,
    key: `doc:${def.id}:${recordId}:${new Date().toISOString().slice(0, 16)}`,
  });
  if (!r.sent) return { link, emailed: false, reason: r.reason }; // not marked sent: nothing reached the client
  await markSent();
  return { link, emailed: true };
}

/** An invoice made from an accepted quote: the full amount (less earlier invoices) or a deposit. */
export async function createInvoiceFromQuote(supabase: SupabaseClient, businessId: string, quoteTable: string, quoteId: string, opts: { depositPercent?: number } = {}): Promise<{ table: string; id: string }> {
  const bp = await getCurrentBlueprint(supabase, businessId);
  return makeInvoiceFromQuote(bp, supabaseOwnerBackend(supabase, businessId), quoteTable, quoteId, opts);
}
