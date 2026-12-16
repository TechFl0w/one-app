import { describe, expect, it } from "vitest";
import { isCampaignPage, shortPageName } from "./siteNames";

describe("shortPageName", () => {
  it("cuts the business name off a page title", () => {
    expect(shortPageName("Fees | Denman Chiropractic Acupuncture and Massage")).toBe("Fees");
    expect(shortPageName("Headache assessment | Van Chiro")).toBe("Headache assessment");
    expect(shortPageName("What to expect – Denman")).toBe("What to expect");
  });
  it("keeps a title with no separator, and keeps hyphenated words", () => {
    expect(shortPageName("westendchiro")).toBe("westendchiro");
    expect(shortPageName("Drop-in hours")).toBe("Drop-in hours");
  });
  it("falls back when the title is empty", () => {
    expect(shortPageName("  ", "contact")).toBe("contact");
  });
});

describe("isCampaignPage", () => {
  it("is a page hidden from search or with an end date", () => {
    const base = { id: "lp_a", slug: "a", title: "A", sections: [] } as never;
    expect(isCampaignPage(base)).toBe(false);
    expect(isCampaignPage({ ...(base as object), noindex: true } as never)).toBe(true);
    expect(isCampaignPage({ ...(base as object), endsOn: "2027-01-01" } as never)).toBe(true);
  });
});
