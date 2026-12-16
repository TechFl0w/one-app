import { describe, expect, it } from "vitest";
import { contractor } from "@/templates/contractor";
import { appointments } from "@/templates/appointments";
import { catalogTables, draftTotals, editableDocument, headerFields, lineChanges, usedBefore } from "./documentDraft";

const { blueprint: bp } = contractor.build({ name: "Spark Electrics", timezone: "America/Vancouver" }, {});
const quote = editableDocument(bp, "tbl_quotes")!;
const invoice = editableDocument(bp, "tbl_invoices")!;

describe("quote and invoice editor", () => {
  it("opens for quotes and invoices, not other tables", () => {
    expect(quote.id).toBe("doc_quote");
    expect(invoice.id).toBe("doc_invoice");
    expect(editableDocument(bp, "tbl_clients")).toBeUndefined();
  });

  it("asks only what the owner fills in: no number, sent, accepted or declined dates, totals or status", () => {
    const ids = headerFields(bp, quote).map((f) => f.id);
    expect(ids.slice(0, 2)).toEqual(["fld_q_title", "fld_q_client"]);
    expect(ids).toEqual(expect.arrayContaining(["fld_q_job", "fld_q_site", "fld_q_scope", "fld_q_valid", "fld_q_tax_rate"]));
    for (const gone of ["fld_q_number", "fld_q_sent", "fld_q_accepted", "fld_q_accepted_by", "fld_q_declined", "fld_q_status", "fld_q_total", "fld_q_terms"]) expect(ids).not.toContain(gone);
    expect(headerFields(bp, invoice).map((f) => f.id)).not.toContain("fld_i_quote");
  });

  it("finds ready-made lines: the rates (price fills in) and any list with a price", () => {
    expect(catalogTables(bp, quote)).toEqual([expect.objectContaining({ table: "tbl_rates", price: "fld_rt_price", viaRate: "fld_ql_rate" })]);
    const clinic = appointments.build({ name: "Van Chiro", timezone: "America/Vancouver" }, { extras: ["documents"] }).blueprint;
    const doc = editableDocument(clinic, "tbl_quotes")!;
    expect(catalogTables(clinic, doc).map((c) => c.table)).toContain("tbl_services");
  });

  it("adds up as you type, tax included", () => {
    expect(draftTotals([{ description: "Panel", qty: 1, price: 1850 }, { description: "Labour", qty: 6, price: 95.5 }], 5)).toEqual({ subtotal: 2423, tax: 121.15, total: 2544.15 });
    expect(draftTotals([{ description: "", qty: NaN, price: 10 }], null)).toEqual({ subtotal: 0, tax: 0, total: 0 });
  });

  it("offers what was quoted before, newest price, once each", () => {
    const items = usedBefore([
      { description: "Mulch (yard)", price: 60, createdAt: "2026-11-01" },
      { description: "mulch (yard)", price: 65, createdAt: "2026-12-01" },
      { description: " ", price: 5, createdAt: "2026-12-02" },
    ]);
    expect(items).toEqual([expect.objectContaining({ label: "mulch (yard)", price: 65, source: "Used before" })]);
  });

  it("works out which lines to add, change and remove, and whether amounts changed", () => {
    const before = [{ id: "a", description: "Panel", qty: 1, price: 1850 }, { id: "b", description: "Permit", qty: 1, price: 150 }];
    const same = lineChanges(before, [{ id: "a", description: "Panel", qty: 1, price: 1850 }, { id: "b", description: "Permit", qty: 1, price: 150 }, { description: "", qty: 1, price: 0 }]);
    expect(same).toMatchObject({ add: [], remove: [], update: [], amounts: false });
    const ch = lineChanges(before, [{ id: "a", description: "Panel 200 A", qty: 1, price: 1850 }, { description: "Labour", qty: 4, price: 95 }]);
    expect(ch.remove).toEqual(["b"]);
    expect(ch.update.map((l) => l.id)).toEqual(["a"]);
    expect(ch.add).toHaveLength(1);
    expect(ch.amounts).toBe(true);
    expect(lineChanges(before, [{ ...before[0], description: "Panel!" }, before[1]]).amounts).toBe(false);
  });
});
