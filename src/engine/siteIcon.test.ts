import { describe, expect, it } from "vitest";
import { letterIcon, siteIconUrl } from "./siteIcon";

describe("letterIcon", () => {
  it("uses the first letter on the accent colour", () => {
    const svg = letterIcon("van Chiro", "#2244AA");
    expect(svg).toContain('fill="#2244AA"');
    expect(svg).toContain(">V</text>");
  });
  it("skips leading symbols, falls back safely and escapes", () => {
    expect(letterIcon("  ‘éclat’ studio")).toContain(">É</text>");
    expect(letterIcon("", "not-a-colour")).toContain('fill="#17694F"');
    expect(letterIcon("<script>")).toContain(">S</text>");
  });
});

describe("siteIconUrl", () => {
  it("is absolute on the app and busts caches per version", () => {
    expect(siteIconUrl("https://app.example/", "van-chiro", 12)).toBe("https://app.example/s/van-chiro/icon?v=12");
  });
});
