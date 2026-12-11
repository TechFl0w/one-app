import { describe, expect, it } from "vitest";
import { Field } from "@/schema/blueprint";
import { changedFields, convertRecords, convertValue } from "./convert";
import { TEMPLATES } from "@/templates";

const f = (o: Record<string, unknown>) => Field.parse({ id: "fld_x", label: "X", ...o });
const text = f({ type: "text" });
const num = f({ type: "number" });
const money = f({ type: "money" });
const check = f({ type: "checkbox" });
const date = f({ type: "date" });
const datetime = f({ type: "datetime" });
const opts = [{ id: "opt_red", label: "Red" }, { id: "opt_blue", label: "Blue" }];
const choice = f({ type: "choice", options: opts });
const many = f({ type: "choice", options: opts, multiple: true });
const ok = (value: unknown) => ({ ok: true, value });

describe("converting a value to a field's new type", () => {
  it("text → number, money and checkbox when it reads as one", () => {
    expect(convertValue(text, num, " 1,250 ")).toEqual(ok(1250));
    expect(convertValue(text, money, "$12.50")).toEqual(ok(12.5));
    expect(convertValue(text, money, "12.50 CAD")).toEqual(ok(12.5));
    expect(convertValue(text, check, "Yes")).toEqual(ok(true));
    expect(convertValue(text, check, "no")).toEqual(ok(false));
    expect(convertValue(text, num, "about ten").ok).toBe(false);
    expect(convertValue(text, check, "maybe").ok).toBe(false);
  });

  it("numbers, booleans and options → text as an owner would read them", () => {
    expect(convertValue(num, text, 3)).toEqual(ok("3"));
    expect(convertValue(money, text, 3)).toEqual(ok("3.00"));
    expect(convertValue(check, text, true)).toEqual(ok("Yes"));
    expect(convertValue(choice, text, "opt_blue")).toEqual(ok("Blue"));
    expect(convertValue(many, text, ["opt_red", "opt_blue"])).toEqual(ok("Red, Blue"));
  });

  it("text ↔ choice by label; one ↔ many", () => {
    expect(convertValue(text, choice, "red")).toEqual(ok("opt_red"));
    expect(convertValue(text, many, "Red, Blue")).toEqual(ok(["opt_red", "opt_blue"]));
    expect(convertValue(text, choice, "Green").ok).toBe(false);
    expect(convertValue(choice, many, "opt_red")).toEqual(ok(["opt_red"]));
    expect(convertValue(many, choice, ["opt_blue"])).toEqual(ok("opt_blue"));
    expect(convertValue(many, choice, ["opt_red", "opt_blue"]).ok).toBe(false);
  });

  it("choice → choice with different options matches labels; a removed option can't convert", () => {
    const renamed = f({ type: "choice", options: [{ id: "opt_r", label: "red" }] });
    expect(convertValue(choice, renamed, "opt_red")).toEqual(ok("opt_r"));
    expect(convertValue(choice, renamed, "opt_blue").ok).toBe(false);
  });

  it("dates follow the business's timezone", () => {
    expect(convertValue(datetime, date, "2026-12-08T04:30:00.000Z", "America/Toronto")).toEqual(ok("2026-12-07"));
    expect(convertValue(date, datetime, "2026-12-08", "America/Toronto")).toEqual(ok("2026-12-08T05:00:00.000Z"));
    expect(convertValue(text, date, "2026-12-08")).toEqual(ok("2026-12-08"));
    expect(convertValue(text, date, "next tuesday").ok).toBe(false);
  });

  it("links: another table, or to/from other types, can't convert; one ↔ many can", () => {
    const link = f({ type: "link", to: "tbl_a" });
    expect(convertValue(link, f({ type: "link", to: "tbl_b" }), "11111111-1111-4111-8111-111111111111").ok).toBe(false);
    expect(convertValue(link, text, "11111111-1111-4111-8111-111111111111").ok).toBe(false);
    expect(convertValue(link, f({ type: "link", to: "tbl_a", multiple: true }), "11111111-1111-4111-8111-111111111111")).toEqual(ok(["11111111-1111-4111-8111-111111111111"]));
  });

  it("respects the new field's limits", () => {
    expect(convertValue(text, f({ type: "number", max: 10 }), "50").ok).toBe(false);
    expect(convertValue(f({ type: "long_text" }), text, "x".repeat(2000)).ok).toBe(false);
  });
});

describe("converting a table's records", () => {
  it("only lists real changes; unconvertible values are cleared and reported", () => {
    const r = convertRecords({ tableId: "tbl", from: text, to: num }, [
      { id: "a", data: { fld_x: "12" } },
      { id: "b", data: { fld_x: "twelve" } },
      { id: "c", data: {} },
    ]);
    expect(r.changes).toEqual([
      { id: "a", table: "tbl", field: "fld_x", before: "12", after: 12 },
      { id: "b", table: "tbl", field: "fld_x", before: "twelve" },
    ]);
    expect(r.problems.map((p) => p.recordId)).toEqual(["b"]);
  });

  it("finds changed fields but not renames", () => {
    const bp = TEMPLATES[0].build({ name: "Biz", timezone: "UTC" }, {}).blueprint;
    const next = structuredClone(bp);
    const t = next.tables.find((x) => x.fields.some((y) => y.type === "text"))!;
    const i = t.fields.findIndex((y) => y.type === "text");
    t.fields[i] = { ...t.fields[i], label: "Renamed" };
    expect(changedFields(bp, next)).toEqual([]);
    const id = t.fields[i].id;
    t.fields[i] = { ...t.fields[i], type: "long_text" } as never;
    expect(changedFields(bp, next).map((c) => c.to.id)).toEqual([id]);
  });
});
