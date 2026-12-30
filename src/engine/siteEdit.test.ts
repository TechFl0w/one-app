import { describe, expect, it } from "vitest";
import { SiteSection } from "@/schema/blueprint";
import { publishableSections, setSectionText } from "./site";
import { addSection, editSection, MAX_SITE_ITEMS, newSectionId, sectionLabel, SITE_SECTION_KINDS } from "./siteEdit";
import { iconMatches } from "./siteIconSearch";

const page = (): SiteSection[] => [
  { id: "sec_hero", type: "hero", title: "Green Thumb", cta: "contact" },
  { id: "sec_points", type: "features", title: "Why us", items: [{ title: "Local", text: "Ten years here" }, { title: "Insured", text: "Fully covered" }] },
  { id: "sec_faq", type: "features", title: "Questions", questions: true, items: [{ title: "Do you mow?", text: "Yes" }] },
  { id: "sec_work", type: "work", items: [{ title: "Backyard", text: "New sod" }] },
  { id: "sec_reviews", type: "reviews", quotes: [{ text: "Great", name: "Sam" }] },
  { id: "sec_cta", type: "cta", title: "Ready for a tidier yard?", cta: "contact" },
];
const items = (s: SiteSection[], id: string) => {
  const x = s.find((y) => y.id === id)!;
  return x.type === "features" || x.type === "work" ? x.items : x.type === "reviews" ? x.quotes : [];
};

describe("editing a website on the page", () => {
  it("moves, copies, deletes and adds cards, keeping the rest", () => {
    let s = page();
    s = editSection(s, "sec_points", { op: "item", index: 1, action: "up" });
    expect(items(s, "sec_points").map((x) => "title" in x && x.title)).toEqual(["Insured", "Local"]);
    s = editSection(s, "sec_points", { op: "item", index: 0, action: "copy" });
    expect(items(s, "sec_points")).toHaveLength(3);
    s = editSection(s, "sec_points", { op: "addItem", after: 0 });
    expect(items(s, "sec_points")[1]).toEqual({ title: "", text: "" });
    s = editSection(s, "sec_points", { op: "item", index: 1, action: "delete" });
    expect(items(s, "sec_points")).toHaveLength(3);
    // Reviews and work have their own lists.
    s = editSection(s, "sec_reviews", { op: "addItem" });
    expect(items(s, "sec_reviews")).toEqual([{ text: "Great", name: "Sam" }, { text: "", name: "" }]);
    s = editSection(s, "sec_work", { op: "item", index: 0, action: "copy" });
    expect(items(s, "sec_work")).toHaveLength(2);
    // Moving the first one earlier changes nothing.
    expect(editSection(s, "sec_points", { op: "item", index: 0, action: "up" })).toEqual(s);
  });

  it("stops at the most cards a section can have", () => {
    let s = page();
    for (let i = 0; i < 20; i++) s = editSection(s, "sec_points", { op: "addItem" });
    expect(items(s, "sec_points")).toHaveLength(MAX_SITE_ITEMS);
    expect(items(editSection(s, "sec_points", { op: "item", index: 0, action: "copy" }), "sec_points")).toHaveLength(MAX_SITE_ITEMS);
  });

  it("gives a card an icon or a photo, one at a time, and takes it off", () => {
    let s = editSection(page(), "sec_points", { op: "media", index: 0, media: { icon: "leaf" } });
    expect(items(s, "sec_points")[0]).toEqual({ title: "Local", text: "Ten years here", icon: "leaf" });
    s = editSection(s, "sec_points", { op: "media", index: 0, media: { image: { path: "b/1/site/a.jpg", name: "a.jpg" } } });
    expect(items(s, "sec_points")[0]).toEqual({ title: "Local", text: "Ten years here", image: { path: "b/1/site/a.jpg", name: "a.jpg" } });
    s = editSection(s, "sec_points", { op: "media", index: 0, media: null });
    expect(items(s, "sec_points")[0]).toEqual({ title: "Local", text: "Ten years here" });
    // Recent work takes a photo, never an icon.
    expect(editSection(s, "sec_work", { op: "media", index: 0, media: { icon: "leaf" } })).toEqual(s);
    s = editSection(s, "sec_work", { op: "media", index: 0, media: { image: { path: "b/1/site/w.jpg", name: "w.jpg" } } });
    expect(items(s, "sec_work")[0]).toMatchObject({ image: { path: "b/1/site/w.jpg" } });
    // Every result still fits the website's own rules.
    for (const x of s) expect(SiteSection.safeParse(x).success).toBe(true);
  });

  it("hides and shows a section, but never the opening, and keeps it when saving", () => {
    let s = editSection(page(), "sec_faq", { op: "hide" });
    expect(s.find((x) => x.id === "sec_faq")?.hidden).toBe(true);
    expect(publishableSections(s).find((x) => x.id === "sec_faq")?.hidden).toBe(true);
    s = editSection(s, "sec_faq", { op: "show" });
    expect(s.find((x) => x.id === "sec_faq")).not.toHaveProperty("hidden");
    expect(editSection(s, "sec_hero", { op: "hide" })).toEqual(s);
    expect(editSection(s, "sec_hero", { op: "remove" })).toEqual(s);
  });

  it("moves sections but keeps the opening on top", () => {
    const s = page();
    expect(editSection(s, "sec_points", { op: "move", by: -1 })).toEqual(s);
    expect(editSection(s, "sec_hero", { op: "move", by: 1 })).toEqual(s);
    expect(editSection(s, "sec_faq", { op: "move", by: -1 }).map((x) => x.id).slice(0, 3)).toEqual(["sec_hero", "sec_faq", "sec_points"]);
    expect(editSection(s, "sec_cta", { op: "move", by: 1 })).toEqual(s);
  });

  it("sets a section's ground, the closing band's button and its words", () => {
    let s = editSection(page(), "sec_points", { op: "ground", ground: "brand" });
    expect(s.find((x) => x.id === "sec_points")?.ground).toBe("brand");
    s = editSection(s, "sec_points", { op: "ground", ground: null });
    expect(s.find((x) => x.id === "sec_points")).not.toHaveProperty("ground");
    s = editSection(s, "sec_cta", { op: "button", cta: "call" });
    s = setSectionText(s, "sec_cta", "button", "  Call   Tom now ");
    expect(s.find((x) => x.id === "sec_cta")).toMatchObject({ cta: "call", button: "Call Tom now" });
    s = setSectionText(s, "sec_cta", "button", "");
    expect(s.find((x) => x.id === "sec_cta")).not.toHaveProperty("button");
    // Only the opening and the closing band have a button of their own.
    expect(setSectionText(s, "sec_points", "button", "Go")).toEqual(s);
    s = editSection(s, "sec_points", { op: "numbered", on: true });
    expect(s.find((x) => x.id === "sec_points")).toMatchObject({ numbered: true });
    expect(editSection(s, "sec_faq", { op: "numbered", on: true })).toEqual(s);
  });

  it("adds every kind of section where the owner clicked +, with a fresh id that fits the rules", () => {
    let s = page();
    const site = { sections: s, pages: [] };
    for (const k of SITE_SECTION_KINDS) {
      const id = newSectionId(site, s, k.kind);
      s = addSection(s, "sec_points", k.kind, id);
      expect(s[2].id).toBe(id);
      expect(SiteSection.safeParse(s[2]).success).toBe(true);
      expect(sectionLabel(s[2])).toBeTruthy();
    }
    expect(new Set(s.map((x) => x.id)).size).toBe(s.length);
    // Never above the opening.
    expect(addSection(page(), null, "faq", "sec_faq_1")[0].id).toBe("sec_hero");
    // A landing page's sections carry its own id.
    expect(newSectionId(site, s, "faq", { id: "lp_spring_cleanup" })).toBe("sec_spring_cleanup_faq_1");
  });

  it("keeps a card with only a picture when saving, and drops an empty one", () => {
    let s = editSection(page(), "sec_points", { op: "addItem" });
    s = editSection(s, "sec_points", { op: "addItem" });
    s = editSection(s, "sec_points", { op: "media", index: 3, media: { icon: "leaf" } });
    expect(items(publishableSections(s), "sec_points")).toHaveLength(3);
  });
});

describe("searching the icon library", () => {
  const names = ["leaf", "sprout", "shovel", "phone", "phone-call", "scissors", "star", "zap", "plug", "check", "heart", "map-pin", "calendar-check", "leafy-green"];
  it("finds icons by the library's names and by everyday words", () => {
    expect(iconMatches(names, "leaf").slice(0, 2)).toEqual(["leaf", "leafy-green"]);
    expect(iconMatches(names, "garden")).toEqual(expect.arrayContaining(["leaf", "sprout", "shovel"]));
    expect(iconMatches(names, "haircut")[0]).toBe("scissors");
    expect(iconMatches(names, "Call us")).toEqual(expect.arrayContaining(["phone", "phone-call"]));
    expect(iconMatches(names, "qqqq")).toEqual([]);
  });
  it("starts from icons that fit the card's words, then everyday ones, never twice", () => {
    const first = iconMatches(names, "", "Licensed electricians, fast");
    expect(first[0]).toBe("zap");
    expect(new Set(first).size).toBe(first.length);
    expect(first.every((n) => names.includes(n))).toBe(true);
    expect(iconMatches(names, "", "", 3)).toHaveLength(3);
  });
});

describe("custom sections: the owner's own words and photos", () => {
  const custom = (): SiteSection[] => [{ id: "sec_page", type: "custom", component: "cmp_page_about" }];
  it("keeps typed words by id, and an emptied one shows the code's words again", () => {
    const typed = setSectionText(custom(), "sec_page", "content.about_title", "  Farming   at Gilbert Plains ");
    expect(typed[0]).toMatchObject({ content: { about_title: "Farming at Gilbert Plains" } });
    expect(SiteSection.parse(typed[0])).toBeTruthy();
    const cleared = setSectionText(typed, "sec_page", "content.about_title", "  ");
    expect(cleared[0]).not.toHaveProperty("content");
    // Only custom sections and proper ids.
    expect(setSectionText(page(), "sec_hero", "content.about_title", "x")).toEqual(page());
    expect(setSectionText(custom(), "sec_page", "content.Bad-Id" as "content.x", "x")).toEqual(custom());
  });
  it("puts a photo in a slot, and null puts back the code's photo", () => {
    const img = { path: "biz/site/a/bins.webp", name: "bins.webp" };
    const set = editSection(custom(), "sec_page", { op: "slot", key: "about_photo", image: img });
    expect(set[0]).toMatchObject({ slots: { about_photo: img } });
    expect(SiteSection.parse(set[0])).toBeTruthy();
    expect(editSection(set, "sec_page", { op: "slot", key: "about_photo", image: null })[0]).not.toHaveProperty("slots");
  });
});
