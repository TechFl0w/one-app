import { describe, expect, it } from "vitest";
import { contractor } from "@/templates/contractor";
import { resolveSeed } from "@/templates/types";
import { memoryStore } from "./store";
import { withComputed } from "./computed";
import { acceptPatch, assignNumber, DEFAULT_DOCUMENT_ACCENT, documentById, documentLook, formatNumber, invoiceFromQuote, loadDocument, makeInvoiceFromQuote, paymentRecord } from "./documents";
import { validateRecordInput, tableOrThrow } from "./records";
import { isoDate, localToday } from "./dates";

// The sample data is dated around the real today (in the business's timezone), so the test is too.
const TODAY = isoDate(localToday(new Date(), "America/Vancouver"));
const { blueprint: bp, seed } = contractor.build({ name: "Greenline Landscaping", timezone: "America/Vancouver" }, {});
const ids = new Map<string, string>();
const rows = seed.map((s, i) => {
  const id = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
  const row = { id, tableId: s.table, data: resolveSeed(s.data, ids), createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z" };
  if (s.ref) ids.set(s.ref, id);
  return row;
});
const store = withComputed(memoryStore(rows), bp);
const quote = documentById(bp, "doc_quote")!;
const invoice = documentById(bp, "doc_invoice")!;
const rec = async (table: string, ref: string) => (await store.getMany(table, [ids.get(ref)!]))[0];

describe("documents", () => {
  it("numbers new quotes and invoices, keeps a number someone typed", async () => {
    expect(formatNumber("Q-", 7)).toBe("Q-0007");
    expect(await assignNumber(bp, "tbl_quotes", { fld_q_title: "x" }, async () => 12)).toMatchObject({ fld_q_number: "Q-0012" });
    expect(await assignNumber(bp, "tbl_quotes", { fld_q_number: "A-1" }, async () => 12)).toMatchObject({ fld_q_number: "A-1" });
    expect(await assignNumber(bp, "tbl_clients", { fld_c_name: "x" }, async () => 12)).toEqual({ fld_c_name: "x" });
  });

  it("skips numbers another record already has (the sample quotes)", async () => {
    let n = 0;
    const used = new Set(["Q-0001", "Q-0002"]);
    const out = await assignNumber(bp, "tbl_quotes", { fld_q_title: "x" }, async () => ++n, undefined, async (_f, v) => used.has(v));
    expect(out).toMatchObject({ fld_q_number: "Q-0003" });
  });

  it("refuses a typed number another quote already has", async () => {
    const used = new Set(["Q-0001"]);
    await expect(assignNumber(bp, "tbl_quotes", { fld_q_number: "Q-0001" }, async () => 9, undefined, async (_f, v) => used.has(v))).rejects.toThrow(/already used/);
    expect(await assignNumber(bp, "tbl_quotes", { fld_q_number: "Q-0005" }, async () => 9, undefined, async (_f, v) => used.has(v))).toMatchObject({ fld_q_number: "Q-0005" });
  });

  it("dates new quotes and invoices: valid 30 days / due in 14 unless the owner chose otherwise", async () => {
    const now = new Date("2026-12-16T20:00:00Z"); // Dec 16 in Vancouver
    expect(await assignNumber(bp, "tbl_quotes", { fld_q_title: "x" }, async () => 1, now)).toMatchObject({ fld_q_valid: "2027-01-15" });
    expect(await assignNumber(bp, "tbl_invoices", { fld_i_title: "x" }, async () => 1, now)).toMatchObject({ fld_i_issued: "2026-12-16", fld_i_due: "2026-12-30" });
    // A date someone typed stays; the due date counts from the issue date they gave.
    expect(await assignNumber(bp, "tbl_quotes", { fld_q_valid: "2026-12-20" }, async () => 1, now)).toMatchObject({ fld_q_valid: "2026-12-20" });
    expect(await assignNumber(bp, "tbl_invoices", { fld_i_issued: "2027-01-01" }, async () => 1, now)).toMatchObject({ fld_i_due: "2027-01-15" });
    const none = { ...bp, documents: bp.documents!.map((d) => (d.kind === "quote" ? { ...d, dueDays: 0 } : d)) };
    expect(await assignNumber(none, "tbl_quotes", { fld_q_title: "x" }, async () => 1, now)).not.toHaveProperty("fld_q_valid");
  });

  it("shows no tax line (and no subtotal) for a business that charges no tax", async () => {
    const q1 = await rec("tbl_quotes", "q1");
    const v = await loadDocument(bp, quote, { ...q1, data: { ...q1.data, fld_q_tax_rate: 0, fld_q_tax: 0, fld_q_total: q1.data.fld_q_subtotal } }, store, TODAY);
    expect(v.totals.map((t) => t.label)).toEqual(["Total"]);
    const named = await loadDocument({ ...bp, business: { ...bp.business, taxName: "GST" } }, quote, q1, store, TODAY);
    expect(named.totals.find((t) => t.rate)).toMatchObject({ label: "GST", rate: 5 });
  });

  it("the look follows the business's document style, then its theme", () => {
    expect(documentLook({})).toMatchObject({ template: "classic", accent: DEFAULT_DOCUMENT_ACCENT, font: "Inter", show: { email: true, columns: "auto" } });
    expect(documentLook({}).paper).toBe("letter");
    expect(documentLook({ business: { currency: "EUR" } }).paper).toBe("a4");
    expect(documentLook({ business: { currency: "CAD" }, documentStyle: { paper: "a4" } }).paper).toBe("a4");
    expect(documentLook({ theme: { colors: { accent: "#123456" }, font: "Lora" } })).toMatchObject({ accent: "#123456", font: "Lora" });
    expect(documentLook({ theme: { colors: { accent: "#123456" } }, documentStyle: { accent: "#654321", template: "bold", show: { email: false } } })).toMatchObject({ accent: "#654321", template: "bold", show: { email: false, phone: true } });
  });

  it("a sent quote shows its lines grouped, totals with tax, and can be accepted", async () => {
    const v = await loadDocument(bp, quote, await rec("tbl_quotes", "q1"), store, TODAY);
    expect(v.state).toBe("sent");
    expect(v.customer).toMatchObject({ name: "Priya Shah", email: "priya@example.com" });
    expect(v.lines.map((l) => l.group)).toContain("Materials");
    const sub = v.lines.reduce((a, l) => a + l.total, 0);
    expect(v.totals.map((t) => t.label)).toEqual(["Subtotal", "Tax", "Total"]);
    expect(v.total).toBeCloseTo(sub * 1.05, 2);
    expect(v.canAccept).toBe(true);
    expect(v.canPay).toBe(false);
  });

  it("accepted quotes can't be accepted again; past their date they expire", async () => {
    const accepted = await loadDocument(bp, quote, await rec("tbl_quotes", "q2"), store, TODAY);
    expect(accepted.state).toBe("accepted");
    expect(accepted.accepted).toMatchObject({ by: "Tom Becker" });
    expect(accepted.canAccept).toBe(false);
    const q1 = await rec("tbl_quotes", "q1");
    const expired = await loadDocument(bp, quote, { ...q1, data: { ...q1.data, fld_q_valid: "2026-11-01" } }, store, TODAY);
    expect(expired.state).toBe("expired");
    expect(expired.canAccept).toBe(false);
  });

  it("accepting records the date and name (the status follows)", () => {
    expect(acceptPatch(quote, "accept", " Priya Shah ", TODAY)).toEqual({ fld_q_accepted: TODAY, fld_q_accepted_by: "Priya Shah" });
    expect(acceptPatch(quote, "decline", "", TODAY)).toEqual({ fld_q_declined: TODAY });
    expect(() => acceptPatch(invoice, "accept", "x", TODAY)).toThrow();
  });

  it("an overdue invoice shows what was paid and what's left, and can be paid online", async () => {
    const v = await loadDocument(bp, invoice, await rec("tbl_invoices", "i1"), store, TODAY);
    expect(v.state).toBe("overdue");
    expect(v.totals.map((t) => t.label)).toEqual(["Subtotal", "Tax", "Total", "Paid", "Balance"]);
    expect(v.balance).toBeCloseTo(v.total - 100, 2);
    expect(v.canPay).toBe(true);
  });

  it("a paid online payment becomes a valid payment record on the invoice", () => {
    const pay = bp.tables.find((t) => t.id === "tbl_payments")!;
    const data = paymentRecord(invoice, ids.get("i1")!, 482.749, TODAY, pay);
    expect(data).toMatchObject({ fld_pay_invoice: ids.get("i1"), fld_pay_amount: 482.75, fld_pay_on: TODAY, fld_pay_title: "Paid online" });
    expect(() => validateRecordInput(pay, data, "create")).not.toThrow();
  });

  it("an invoice from a quote copies its client, job, site and every line", async () => {
    const q = await rec("tbl_quotes", "q1");
    const lines = rows.filter((r) => r.tableId === "tbl_quote_lines" && r.data.fld_ql_parent === q.id);
    const made = invoiceFromQuote(bp, invoice, quote, q, lines);
    expect(made.invoice).toMatchObject({ fld_i_client: q.data.fld_q_client, fld_i_title: q.data.fld_q_title, fld_i_quote: q.id, fld_i_job: q.data.fld_q_job, fld_i_site: q.data.fld_q_site });
    expect(made.lines).toHaveLength(lines.length);
    for (const l of made.lines) expect(() => validateRecordInput(tableOrThrow(bp, "tbl_invoice_lines"), { ...l, fld_il_parent: q.id }, "create")).not.toThrow();
  });
});

describe("deposit, then the rest", () => {
  it("a 50% deposit invoice, then a final invoice that takes it off", async () => {
    const { memoryBackend } = await import("@/agent/memoryBackend");
    const { backend } = memoryBackend({ blueprint: bp, records: rows.map((r) => ({ ...r, data: { ...r.data } })) });
    const q = ids.get("q1")!;
    await backend.updateRecord("tbl_quotes", q, { fld_q_accepted: TODAY, fld_q_accepted_by: "Priya Shah" });
    const quote = await backend.getRecord("tbl_quotes", q);
    const sub = Number(quote.data.fld_q_subtotal);
    const dep = await makeInvoiceFromQuote(bp, backend, "tbl_quotes", q, { depositPercent: 50 });
    const depRec = await backend.getRecord("tbl_invoices", dep.id);
    expect(depRec.data.fld_i_subtotal).toBeCloseTo(sub / 2, 2);
    expect(String(depRec.data.fld_i_title)).toMatch(/deposit/);
    const rest = await makeInvoiceFromQuote(bp, backend, "tbl_quotes", q);
    const restRec = await backend.getRecord("tbl_invoices", rest.id);
    expect(restRec.data.fld_i_subtotal).toBeCloseTo(sub / 2, 2);
    expect(rest.id).not.toBe(dep.id);
    // fully invoiced: asking again returns the last one
    expect((await makeInvoiceFromQuote(bp, backend, "tbl_quotes", q)).id).toBe(rest.id);
  });
  it("a quote that isn't accepted can't be invoiced", async () => {
    const { memoryBackend } = await import("@/agent/memoryBackend");
    const { backend } = memoryBackend({ blueprint: bp, records: rows });
    await expect(makeInvoiceFromQuote(bp, backend, "tbl_quotes", ids.get("q1")!)).rejects.toThrow(/accepted/);
  });
});
