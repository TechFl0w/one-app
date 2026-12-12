import { describe, expect, it } from "vitest";
import { pageCommentLabel, pageCommentsMessage, pageCommentsShown, type PageComment } from "./pageComments";

const board = { id: "blk_board", type: "custom", title: "Content board", component: "cmp_content_board" };
const card: PageComment = { target: { kind: "element", block: board, tag: "article", text: "The Point Grey Gun", path: "div.cols > section:nth-of-type(1) > article" }, text: "Cards look barren\nshow the thumbnail" };
const area: PageComment = {
  target: { kind: "area", blocks: [{ block: board, left: 0.5, top: 0.3, right: 1, bottom: 1, text: "Filming 0" }, { block: { id: "blk_n", type: "number" }, left: 0, top: 0, right: 1, bottom: 1, text: "" }] },
  text: "Too much empty space",
};

describe("page comments", () => {
  it("labels what was picked", () => {
    expect(pageCommentLabel(card.target)).toBe("Screen “Content board” · card “The Point Grey Gun”");
    expect(pageCommentLabel(area.target)).toBe("Area · Screen “Content board”, Number");
  });

  it("tells the assistant the block, element, area and to leave the rest alone", () => {
    const m = pageCommentsMessage([card, area], { id: "pg_content", label: "Content" });
    expect(m).toContain("2 comments on the page “Content” (pg_content)");
    expect(m).toContain("keep everything I didn't comment on as it is");
    expect(m).toContain("1. In block blk_board (custom, “Content board”, component cmp_content_board), on <article> “The Point Grey Gun” at div.cols > section:nth-of-type(1) > article:\n   Cards look barren\n   show the thumbnail");
    expect(m).toContain("2. On a box drawn around the area from 50%–100% across and 30%–100% down of block blk_board");
    expect(m).toContain("(showing: “Filming 0”); and the whole block of block blk_n (number)");
  });

  it("shows the owner their own words", () => {
    expect(pageCommentsShown([card], "Content")).toBe("Comments on Content:\n1. Screen “Content board” · card “The Point Grey Gun” — Cards look barren\nshow the thumbnail");
  });
});
