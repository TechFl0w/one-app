import { describe, expect, it } from "vitest";
import { cleanOrder, copyKey, itemSource, resolveItems } from "./siteItems";

const SEASONS = [{ title: "Spring" }, { title: "Summer" }, { title: "Fall" }, { title: "Winter" }];

describe("repeating items", () => {
  it("shows the code's items, keyed 1..n, with no order", () => {
    expect(resolveItems(SEASONS, undefined).map((s) => [s.key, s.title])).toEqual([["1", "Spring"], ["2", "Summer"], ["3", "Fall"], ["4", "Winter"]]);
  });

  it("follows the owner's order: moved, copied and removed items", () => {
    const out = resolveItems(SEASONS, ["2", "1", "c1x1", "4"]);
    expect(out.map((s) => [s.key, s.title])).toEqual([["2", "Summer"], ["1", "Spring"], ["c1x1", "Spring"], ["4", "Winter"]]);
  });

  it("skips keys the code no longer has, and falls back when none are left", () => {
    expect(resolveItems(SEASONS.slice(0, 2), ["3", "2", "c4x1"]).map((s) => s.key)).toEqual(["2"]);
    expect(resolveItems(SEASONS.slice(0, 2), ["7", "c9x1"]).map((s) => s.key)).toEqual(["1", "2"]);
  });

  it("makes a copy key that isn't taken, from the item's source", () => {
    expect(copyKey("3", ["1", "2", "3", "c3x1"])).toBe("c3x2");
    expect(copyKey("c3x2", ["c3x1", "c3x2"])).toBe("c3x3");
    expect(itemSource("c12x4")).toBe(12);
    expect(itemSource("0")).toBeNull();
    expect(itemSource("x")).toBeNull();
  });

  it("cleans a sent order", () => {
    expect(cleanOrder(["1", "1", "c2x1", "bad", 3, "0"])).toEqual(["1", "c2x1"]);
    expect(cleanOrder([])).toBeNull();
    expect(cleanOrder("1,2")).toBeNull();
  });
});
