import { describe, expect, it } from "vitest";
import { Blueprint } from "@/schema/blueprint";
import { demoBlueprint } from "@/demo/salon";
import { computedCurrencies, valueText } from "./format";

describe("money worked out from prices in another currency", () => {
  const bp = Blueprint.parse({
    ...demoBlueprint,
    tables: [
      ...demoBlueprint.tables,
      { id: "tbl_parts", label: "Parts", primaryField: "fld_pt_name", fields: [
        { id: "fld_pt_name", label: "Part", type: "text" },
        { id: "fld_pt_qty", label: "Quantity", type: "number" },
        { id: "fld_pt_cost", label: "Price each", type: "money", currency: "USD" },
        { id: "fld_pt_total", label: "Total", type: "formula", format: "money", expression: "round(coalesce(fld_pt_qty, 1) * fld_pt_cost, 2)" },
        { id: "fld_pt_plain", label: "Plain", type: "formula", format: "money", expression: "fld_pt_qty * 2" },
      ] },
    ],
  });
  it("shows a total of US$ prices in US$, and others in the business's currency", () => {
    const map = computedCurrencies(bp);
    expect(map).toEqual({ fld_pt_total: "USD" });
    const total = bp.tables.find((t) => t.id === "tbl_parts")!.fields.find((f) => f.id === "fld_pt_total")!;
    expect(valueText(total, 6829, {}, { timezone: "America/Winnipeg", currency: "CAD", computedCurrency: map })).toBe("US$6,829");
    expect(valueText(total, 6829, {}, { timezone: "America/Winnipeg", currency: "CAD" })).toBe("$6,829");
  });
});
