import { describe, expect, it } from "vitest";
import { classifyClick, cleanEventName, groupClicks } from "./siteClicks";

describe("classifyClick", () => {
  it("counts booking: Tailor Waves', booking tools and booking words", () => {
    expect(classifyClick("#book", "Book now")).toEqual({ kind: "book", label: "Book now" });
    expect(classifyClick("https://vancouver-chiropractor.janeapp.com/#/staff_member/13", " Book with\n Jane ")).toEqual({ kind: "book", label: "Book with Jane" });
    expect(classifyClick("https://calendly.com/x", "")).toEqual({ kind: "book", label: "calendly.com" });
    expect(classifyClick("/book/van-chiro", "Pick a time")).toEqual({ kind: "book", label: "Pick a time" });
    expect(classifyClick("https://example.com/x", "Book an appointment")).toEqual({ kind: "book", label: "Book an appointment" });
  });
  it("sorts calls, texts, emails, directions, social and other links", () => {
    expect(classifyClick("tel:+16045550101", "604-555-0101")?.kind).toBe("call");
    expect(classifyClick("sms:+16045550101")?.label).toBe("+16045550101");
    expect(classifyClick("mailto:hi@example.com?subject=x")).toEqual({ kind: "email", label: "hi@example.com" });
    expect(classifyClick("https://www.google.com/maps/dir/?api=1&destination=x", "")?.kind).toBe("directions");
    expect(classifyClick("https://maps.app.goo.gl/abc")?.kind).toBe("directions");
    expect(classifyClick("https://www.instagram.com/dralexa", "Instagram")?.kind).toBe("social");
    expect(classifyClick("https://www.example.org/article")).toEqual({ kind: "outbound", label: "example.org" });
  });
  it("counts in-page jumps by their text and ignores empty links", () => {
    expect(classifyClick("#quiz", "Take the 2-minute quiz")).toEqual({ kind: "section", label: "Take the 2-minute quiz" });
    expect(classifyClick("#faq", "")).toEqual({ kind: "section", label: "#faq" });
    expect(classifyClick("#", "Dr. Alexa")).toBeNull();
    expect(classifyClick("javascript:alert(1)", "x")).toBeNull();
    expect(classifyClick("", "x")).toBeNull();
  });
  it("keeps labels short", () => {
    expect(classifyClick("#x", "a".repeat(200))?.label).toHaveLength(80);
  });
});

describe("cleanEventName", () => {
  it("accepts a short name, rejects nothing", () => {
    expect(cleanEventName("  Quiz   started ")).toBe("Quiz started");
    expect(cleanEventName("")).toBeNull();
    expect(cleanEventName(42)).toBeNull();
    expect(cleanEventName("x".repeat(100))).toHaveLength(60);
  });
});

describe("groupClicks", () => {
  it("totals per page and kind, labels most-clicked first", () => {
    const g = groupClicks([
      { page_id: "lp_a", kind: "book", label: "Book with Jane", count: 3 },
      { page_id: "lp_a", kind: "book", label: "Book with Jane", count: 2 },
      { page_id: "lp_a", kind: "event", label: "Quiz started", count: 7 },
      { page_id: "lp_a", kind: "bogus", label: "x", count: 9 },
      { page_id: "home", kind: "call", label: "Call", count: 1 },
    ]);
    expect(g.lp_a.total).toBe(12);
    expect(g.lp_a.byKind).toEqual({ book: 5, event: 7 });
    expect(g.lp_a.items[0]).toEqual({ kind: "event", label: "Quiz started", count: 7 });
    expect(g.home.byKind.call).toBe(1);
  });
});
