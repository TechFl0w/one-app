import { describe, expect, it } from "vitest";
import { webAddress } from "./webAddress";

describe("webAddress", () => {
  it("turns a product link into a link with a short label", () => {
    expect(webAddress("https://www.autometaldirect.com/quarter-panel-oe-style-lh-72-74-barracuda")).toEqual({
      href: "https://www.autometaldirect.com/quarter-panel-oe-style-lh-72-74-barracuda",
      label: "autometaldirect.com/quarter-panel-oe-style-lh-7…",
    });
  });
  it("keeps a home page short", () => {
    expect(webAddress(" https://summitracing.com/ ")).toEqual({ href: "https://summitracing.com/", label: "summitracing.com" });
  });
  it("leaves plain text, sentences with a link in them, and other schemes alone", () => {
    expect(webAddress("Year One")).toBeNull();
    expect(webAddress("see https://example.com")).toBeNull();
    expect(webAddress("javascript:alert(1)")).toBeNull();
    expect(webAddress("www.example.com")).toBeNull();
    expect(webAddress(42)).toBeNull();
  });
});
