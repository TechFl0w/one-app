import { describe, expect, it } from "vitest";
import { commentLabel, siteCommentsMessage, siteCommentsShown, type SiteComment } from "./siteComments";

const hero: SiteComment = { target: { sectionId: "sec_hero", sectionType: "hero", tag: "h1", text: "Fresh cuts, friendly faces" }, text: "Make this shorter" };
const custom: SiteComment = {
  target: { sectionId: "sec_page", sectionType: "custom", component: "cmp_site", tag: "button", text: "Book now", path: "section.hero > div > button:nth-of-type(2)" },
  text: "Make this green\nand bigger",
};

describe("site comments", () => {
  it("labels what was clicked", () => {
    expect(commentLabel(hero.target)).toBe("Hero · heading “Fresh cuts, friendly faces”");
    expect(commentLabel({ sectionId: "nav", sectionType: "nav", tag: "div", text: "" })).toBe("Top bar · part");
  });

  it("tells the assistant the section, element and path", () => {
    const m = siteCommentsMessage([hero, custom]);
    expect(m).toContain("2 comments on the website’s home page");
    expect(m).toContain("1. In section sec_hero (hero), on <h1> “Fresh cuts, friendly faces”:\n   Make this shorter");
    expect(m).toContain("2. In section sec_page (custom, component cmp_site), on <button> “Book now” at section.hero > div > button:nth-of-type(2):\n   Make this green\n   and bigger");
  });

  it("names a landing page", () => {
    expect(siteCommentsMessage([hero], { id: "lp_spring", title: "Spring offer" })).toContain("a comment on the landing page “Spring offer” (lp_spring)");
  });

  it("shows the owner their own words", () => {
    expect(siteCommentsShown([hero])).toBe("Website comments:\n1. Hero · heading “Fresh cuts, friendly faces” — Make this shorter");
  });
});
