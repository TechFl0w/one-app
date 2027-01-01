import { describe, expect, it } from "vitest";
import { Blueprint, emptyBlueprint } from "@/schema/blueprint";
import { applyChangeSet } from "./changeSet";
import { blueprintForStaff, documentKeepsFromStaff, staffAccessSummary, staffHiddenFields, storedStaffHidden, suggestedStaffHiding } from "./staffAccess";
import { TEMPLATES } from "@/templates";

const block = (id: string, table: string, extra: object = {}) => ({ id, type: "table" as const, x: 0, y: 0, w: 12, h: 4, source: { table, ...extra } });

function shop(): Blueprint {
  return Blueprint.parse({
    ...emptyBlueprint({ name: "Crew Co", type: "contractor", timezone: "America/Winnipeg" }),
    tables: [
      {
        id: "tbl_crew",
        label: "Crew",
        primaryField: "fld_name",
        fields: [
          { id: "fld_name", label: "Name", type: "text" },
          { id: "fld_pay", label: "Pay rate", type: "money", staffHidden: true },
          { id: "fld_charge", label: "Charge rate", type: "money" },
        ],
      },
      {
        id: "tbl_hours",
        label: "Hours",
        staffAccess: "own",
        primaryField: "fld_day",
        fields: [
          { id: "fld_day", label: "Day", type: "date" },
          { id: "fld_who", label: "Who", type: "link", to: "tbl_crew" },
          { id: "fld_hours", label: "Hours", type: "number" },
          { id: "fld_rate", label: "Pay rate", type: "money", staffHidden: true, fill: { from: "fld_who", field: "fld_pay" } },
          { id: "fld_cost", label: "Cost", type: "formula", expression: "fld_hours * fld_rate", format: "money" },
          { id: "fld_charged", label: "Charged", type: "rollup", via: "fld_who", field: "fld_charge", agg: "sum" },
          { id: "fld_paid", label: "Crew pay", type: "rollup", via: "fld_who", field: "fld_pay", agg: "sum" },
          { id: "fld_run", label: "Payroll run", type: "link", to: "tbl_payroll" },
        ],
      },
      { id: "tbl_payroll", label: "Payroll", staffAccess: "hidden", primaryField: "fld_name", fields: [{ id: "fld_name", label: "Run", type: "text" }, { id: "fld_total", label: "Total", type: "money" }] },
    ],
    pages: [
      { id: "pg_crew", label: "Crew", menuOrder: 0, hidden: false, layout: { columns: 12, blocks: [block("blk_crew", "tbl_crew", { sort: [{ field: "fld_pay", dir: "desc" }] })] } },
      { id: "pg_payroll", label: "Payroll", menuOrder: 1, hidden: false, layout: { columns: 12, blocks: [block("blk_pay", "tbl_payroll")] } },
      { id: "pg_payroll_record", label: "Payroll run", menuOrder: 2, hidden: false, recordOf: "tbl_payroll", layout: { columns: 12, blocks: [{ id: "blk_d", type: "details", x: 0, y: 0, w: 12, h: 4 }] } },
      {
        id: "pg_mix",
        label: "Dashboard",
        menuOrder: 3,
        hidden: false,
        layout: { columns: 12, blocks: [block("blk_h", "tbl_hours", { filters: [{ field: "fld_rate", op: "gt", value: 0 }] }), { id: "blk_sum", type: "number", x: 0, y: 4, w: 4, h: 2, source: { table: "tbl_crew", agg: "sum", field: "fld_pay" } }, block("blk_p2", "tbl_payroll")] },
      },
    ],
  });
}

describe("staff access", () => {
  it("hides marked fields, links into hidden tables and everything worked out from them", () => {
    const h = staffHiddenFields(shop());
    expect([...h.get("tbl_crew")!]).toEqual(["fld_pay"]);
    expect([...h.get("tbl_hours")!].sort()).toEqual(["fld_cost", "fld_paid", "fld_rate", "fld_run"]);
    // A rollup of something staff may see stays.
    expect(h.get("tbl_hours")!.has("fld_charged")).toBe(false);
  });

  it("the database keeps only stored fields (computed ones aren't stored)", () => {
    expect(storedStaffHidden(shop()).get("tbl_hours")).toEqual(["fld_rate", "fld_run"]);
  });

  it("never hides a table's main field", () => {
    const bp = shop();
    bp.tables[0].fields[0].staffHidden = true;
    expect(staffHiddenFields(bp).get("tbl_crew")!.has("fld_name")).toBe(false);
    expect(storedStaffHidden(bp).get("tbl_crew")).toEqual(["fld_pay"]);
  });

  it("gives staff a setup without hidden fields, pages or blocks", () => {
    const bp = blueprintForStaff(shop());
    expect(bp.tables.find((t) => t.id === "tbl_crew")!.fields.map((f) => f.id)).toEqual(["fld_name", "fld_charge"]);
    const page = (id: string) => bp.pages.find((p) => p.id === id)!;
    expect(page("pg_payroll").hidden).toBe(true);
    expect(page("pg_payroll_record").hidden).toBe(true);
    expect(page("pg_crew").layout.blocks[0].source!.sort).toEqual([]);
    // The hours list stays (its filter on pay goes), the sum of pay and the payroll list go.
    expect(page("pg_mix").hidden).toBe(false);
    expect(page("pg_mix").layout.blocks.map((b) => b.id)).toEqual(["blk_h"]);
    expect(page("pg_mix").layout.blocks[0].source!.filters).toEqual([]);
    // Still a valid setup.
    expect(() => Blueprint.parse(bp)).not.toThrow();
  });

  it("is changed with one undoable setup change", () => {
    const bp = shop();
    const r = applyChangeSet(bp, { baseVersion: bp.version, source: "ui", ops: [{ op: "setStaffAccess", tableId: "tbl_crew", access: "view", fields: { fld_pay: false, fld_charge: true } }] });
    const crew = r.blueprint.tables.find((t) => t.id === "tbl_crew")!;
    expect(crew.staffAccess).toBe("view");
    expect(crew.fields.find((f) => f.id === "fld_pay")!.staffHidden).toBeUndefined();
    expect(crew.fields.find((f) => f.id === "fld_charge")!.staffHidden).toBe(true);
    const back = applyChangeSet(r.blueprint, { baseVersion: r.blueprint.version, source: "undo", ops: r.inverse.ops });
    expect(back.blueprint.tables).toEqual(bp.tables);
  });

  it("suggests pay, costs and books, and the panel lists what's kept", () => {
    const bp = shop();
    bp.tables[2].staffAccess = undefined;
    bp.tables[0].fields[1].staffHidden = undefined;
    const s = suggestedStaffHiding(bp);
    expect(s.tables).toEqual(["tbl_payroll"]);
    expect(s.fields).toContainEqual({ table: "tbl_crew", field: "fld_pay" });
    expect(s.fields).not.toContainEqual({ table: "tbl_crew", field: "fld_charge" });
    const summary = staffAccessSummary(shop());
    expect(summary.suggested.tables).toEqual([]);
    const hours = summary.tables.find((t) => t.id === "tbl_hours")!;
    expect(hours.access).toBe("own");
    expect(hours.alsoHidden.sort()).toEqual(["Cost", "Crew pay", "Payroll run"]);
  });

  it("hides totals over a table where staff see only their own records", () => {
    const bp = shop();
    bp.tables[0].fields.push({ id: "fld_logged", label: "Hours logged", type: "rollup", from: "tbl_hours", via: "fld_who", field: "fld_hours", agg: "sum" } as never);
    expect(staffHiddenFields(Blueprint.parse(bp)).get("tbl_crew")!.has("fld_logged")).toBe(true);
    bp.tables[1].staffAccess = "edit";
    expect(staffHiddenFields(Blueprint.parse(bp)).get("tbl_crew")!.has("fld_logged")).toBe(false);
  });

  it("leaves the change history off staff pages and suggests a payments list", () => {
    const bp = shop();
    bp.pages[0].layout.blocks.push({ id: "blk_act", type: "activity", x: 0, y: 4, w: 12, h: 4 } as never);
    expect(blueprintForStaff(Blueprint.parse(bp)).pages[0].layout.blocks.map((b) => b.id)).toEqual(["blk_crew"]);
    bp.tables.push({ id: "tbl_payments", label: "Payments", primaryField: "fld_name", fields: [{ id: "fld_name", label: "Ref", type: "text" }] } as never);
    expect(suggestedStaffHiding(Blueprint.parse(bp)).tables).toContain("tbl_payments");
  });

  it("knows when a document's client link would show staff something kept from them", () => {
    const tpl = TEMPLATES.find((x) => x.id === "contractor")!;
    const answers = Object.fromEntries(tpl.questions.map((q) => [q.id, (q as { default?: unknown }).default]));
    const bp = tpl.build({ name: "Test", timezone: "UTC" }, answers as never).blueprint;
    const invoice = bp.documents!.find((d) => d.kind === "invoice" && d.pay)!;
    const quote = bp.documents!.find((d) => d.kind === "quote")!;
    expect(documentKeepsFromStaff(bp, invoice)).toBe(false);
    expect(documentKeepsFromStaff(blueprintForStaff(bp), invoice)).toBe(false);
    // Hiding payments hides what's been paid and the balance on invoices, but not quotes.
    const noPayments = { ...bp, tables: bp.tables.map((t) => (t.id === invoice.pay!.table ? { ...t, staffAccess: "hidden" as const } : t)) };
    expect(documentKeepsFromStaff(blueprintForStaff(noPayments), invoice)).toBe(true);
    expect(documentKeepsFromStaff(blueprintForStaff(noPayments), quote)).toBe(false);
    // Lines staff only partly see.
    const ownLines = { ...bp, tables: bp.tables.map((t) => (t.id === quote.lines.table ? { ...t, staffAccess: "own" as const } : t)) };
    expect(documentKeepsFromStaff(blueprintForStaff(ownLines), quote)).toBe(true);
  });

  it("every template still gives staff a valid setup", () => {
    for (const tpl of TEMPLATES) {
      const answers = Object.fromEntries(tpl.questions.map((q) => [q.id, (q as { default?: unknown }).default]));
      const { blueprint } = tpl.build({ name: "Test", timezone: "UTC" }, answers as never);
      expect(() => Blueprint.parse(blueprintForStaff(blueprint)), tpl.id).not.toThrow();
    }
  });
});
