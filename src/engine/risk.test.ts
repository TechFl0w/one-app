import { describe, expect, it } from "vitest";
import { amountChanges, onlyFirstAmounts, recordUpdateIsRisky } from "./risk";
import { demoBlueprint } from "@/demo/salon";

describe("risk policy", () => {
  const bookings = demoBlueprint.tables.find((t) => t.id === "tbl_bookings")!;
  it("treats money changes as risky, other edits as safe", () => {
    expect(recordUpdateIsRisky(bookings, { fld_amount: 60 })).toBe(true);
    expect(recordUpdateIsRisky(bookings, { fld_notes: "x", fld_amount: null })).toBe(true);
    expect(recordUpdateIsRisky(bookings, { fld_notes: "x" })).toBe(false);
  });
  it("with the current values, only an amount that changes is risky", () => {
    expect(recordUpdateIsRisky(bookings, { fld_notes: "x", fld_amount: 60 }, { fld_amount: 60 })).toBe(false);
    expect(recordUpdateIsRisky(bookings, { fld_amount: "60" }, { fld_amount: 60 })).toBe(false);
    expect(recordUpdateIsRisky(bookings, { fld_amount: null }, {})).toBe(false);
    expect(recordUpdateIsRisky(bookings, { fld_amount: 150 }, { fld_amount: 0 })).toBe(true);
    expect(recordUpdateIsRisky(bookings, { fld_amount: 0 }, {})).toBe(true);
    expect(recordUpdateIsRisky(bookings, { fld_amount: null }, { fld_amount: 40 })).toBe(true);
  });
});

describe("amounts an owner's form changes", () => {
  const machines = { fields: [{ id: "fld_name", type: "text" }, { id: "fld_price", type: "money" }, { id: "fld_year", type: "number" }] };
  it("lists only money fields whose amount moves", () => {
    expect(amountChanges(machines, { fld_name: "Combine", fld_price: 890000, fld_year: 2026 }, { fld_name: "Old" })).toEqual([{ field: "fld_price", from: null, to: 890000 }]);
    expect(amountChanges(machines, { fld_price: 890000 }, { fld_price: "890000" })).toEqual([]);
    expect(amountChanges(machines, { fld_price: null }, { fld_price: 5 })).toEqual([{ field: "fld_price", from: 5, to: null }]);
  });
  // A machine's purchase price typed in for the first time isn't a price change: no question.
  it("a first amount into an empty field needs no OK; changing or clearing one does", () => {
    expect(onlyFirstAmounts(amountChanges(machines, { fld_price: 890000 }, {}))).toBe(true);
    expect(onlyFirstAmounts(amountChanges(machines, { fld_price: 900000 }, { fld_price: 890000 }))).toBe(false);
    expect(onlyFirstAmounts(amountChanges(machines, { fld_price: null }, { fld_price: 890000 }))).toBe(false);
  });
});
