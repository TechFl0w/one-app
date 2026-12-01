import { describe, expect, it } from "vitest";
import type { Table } from "@/schema/blueprint";
import { marketingConsentField, optInValues } from "./consent";

const table = (fields: { id: string; label: string; type: string }[]) => ({ id: "tbl_leads", label: "Leads", fields }) as unknown as Table;

describe("marketing opt-in", () => {
  it("finds the marketing tick box, not other consents", () => {
    expect(marketingConsentField(table([{ id: "fld_photo", label: "Photo consent", type: "checkbox" }, { id: "fld_news", label: "Newsletter", type: "checkbox" }]))).toBe("fld_news");
    expect(marketingConsentField(table([{ id: "fld_photo", label: "Photo consent", type: "checkbox" }]))).toBeUndefined();
    expect(marketingConsentField(table([{ id: "fld_news", label: "Newsletter", type: "text" }]))).toBeUndefined();
  });

  it("writes true when ticked and never false", () => {
    const t = table([{ id: "fld_news", label: "Newsletter", type: "checkbox" }]);
    expect(optInValues(t, true)).toEqual({ fld_news: true });
    expect(optInValues(t, false)).toEqual({});
    expect(optInValues(table([]), true)).toEqual({});
  });
});
