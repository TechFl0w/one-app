import { describe, expect, it } from "vitest";
import { periodDays, rateOf, siteAnalytics } from "./siteAnalytics";

const pages = [{ id: "home", title: "Home page" }, { id: "lp_headache", title: "Headaches" }, { id: "lp_west", title: "West End" }];
const stats = [
  { page_id: "lp_headache", day: "2026-12-09", views: 40, leads: 2 },
  { page_id: "lp_headache", day: "2026-12-10", views: 10, leads: 1 },
  { page_id: "home", day: "2026-12-10", views: 5, leads: 0 },
  { page_id: "lp_headache", day: "2026-11-01", views: 999, leads: 9 },
];
const clicks = [
  { page_id: "lp_headache", day: "2026-12-10", kind: "book", label: "Book with Jane", clicks: 3 },
  { page_id: "lp_headache", day: "2026-12-10", kind: "call", label: "604-555", clicks: 1 },
  { page_id: "lp_headache", day: "2026-12-10", kind: "event", label: "Quiz started", clicks: 6 },
  { page_id: "home", day: "2026-12-09", kind: "book", label: "Book", clicks: 1 },
];

describe("periodDays", () => {
  it("lists the last n days, oldest first, across months", () => {
    expect(periodDays("2026-12-02", 3)).toEqual(["2026-11-30", "2026-12-01", "2026-12-02"]);
  });
});

describe("siteAnalytics", () => {
  it("totals the period, day by day with empty days as 0", () => {
    const a = siteAnalytics(stats, clicks, { today: "2026-12-10", days: 7, pages });
    expect(a.daily).toHaveLength(7);
    expect(a.daily[0]).toEqual({ day: "2026-12-04", visits: 0, leads: 0, book: 0, calls: 0 });
    expect(a.daily[6]).toEqual({ day: "2026-12-10", visits: 15, leads: 1, book: 3, calls: 1 });
    expect(a.totals).toEqual({ visits: 55, leads: 3, book: 4, calls: 1 });
  });
  it("lists pages busiest first, including ones without visitors", () => {
    const a = siteAnalytics(stats, clicks, { today: "2026-12-10", days: 7, pages });
    expect(a.pages.map((p) => [p.id, p.visits, p.book])).toEqual([["lp_headache", 50, 3], ["home", 5, 1], ["lp_west", 0, 0]]);
    expect(a.clicks.lp_headache.byKind).toEqual({ book: 3, call: 1, event: 6 });
  });
  it("narrows to one page", () => {
    const a = siteAnalytics(stats, clicks, { today: "2026-12-10", days: 7, pages, page: "home" });
    expect(a.totals).toEqual({ visits: 5, leads: 0, book: 1, calls: 0 });
    expect(a.pages.map((p) => p.id)).toEqual(["home"]);
    expect(Object.keys(a.clicks)).toEqual(["home"]);
  });
  it("keeps a removed page that had visitors", () => {
    const a = siteAnalytics([{ page_id: "lp_old", day: "2026-12-10", views: 2, leads: 0 }], [], { today: "2026-12-10", days: 7, pages: [] });
    expect(a.pages).toEqual([{ id: "lp_old", title: "Removed page", visits: 2, leads: 0, book: 0, calls: 0 }]);
  });
});

describe("rateOf", () => {
  it("is a share of visits", () => {
    expect(rateOf(1, 8)).toBe("12.5%");
    expect(rateOf(1, 0)).toBe("–");
  });
});
