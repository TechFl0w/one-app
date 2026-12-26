import { describe, expect, it } from "vitest";
import { costOf, effectiveMarkup, markupText, parseMarkup, shopPrice } from "./markup";

describe("parseMarkup", () => {
  it("takes plain numbers and an x", () => {
    expect(parseMarkup("2")).toBe(2);
    expect(parseMarkup(" 2.5x ")).toBe(2.5);
    expect(parseMarkup("1.25×")).toBe(1.25);
  });
  it("refuses below cost, above 10× and junk", () => {
    expect(parseMarkup("0.5")).toBeNull();
    expect(parseMarkup("11")).toBeNull();
    expect(parseMarkup("")).toBeNull();
    expect(parseMarkup("two")).toBeNull();
    expect(parseMarkup("2.555")).toBeNull();
  });
});

describe("effectiveMarkup", () => {
  it("prefers the shop, then Control center, then the server, then 1", () => {
    expect(effectiveMarkup({ shop: 3, platform: 2, env: { ONE_AI_CREDIT_MARKUP: "1.5" } })).toEqual({ markup: 3, source: "shop" });
    expect(effectiveMarkup({ shop: null, platform: "2", env: { ONE_AI_CREDIT_MARKUP: "1.5" } })).toEqual({ markup: 2, source: "control" });
    expect(effectiveMarkup({ env: { ONE_AI_CREDIT_MARKUP: "1.5" } })).toEqual({ markup: 1.5, source: "server" });
    expect(effectiveMarkup({ env: {} })).toEqual({ markup: 1, source: "default" });
  });
  it("ignores values out of range", () => {
    expect(effectiveMarkup({ shop: 0.5, platform: 40, env: { ONE_AI_CREDIT_MARKUP: "abc" } })).toEqual({ markup: 1, source: "default" });
  });
});

describe("prices", () => {
  it("turns cost into the shop's dollars and back", () => {
    expect(shopPrice(1.234, 2)).toBe(2.47);
    expect(costOf(5, 2)).toBe(2.5);
    expect(shopPrice(costOf(5, 3), 3)).toBe(5);
  });
  it("writes markups short", () => {
    expect(markupText(2)).toBe("2×");
    expect(markupText(2.5)).toBe("2.5×");
    expect(markupText(1.25)).toBe("1.25×");
  });
});
