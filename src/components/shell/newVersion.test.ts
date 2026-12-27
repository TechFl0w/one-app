import { describe, expect, it } from "vitest";
import { isNewerBuild } from "./newVersion";

describe("isNewerBuild", () => {
  it("is true only when both builds are known and differ", () => {
    expect(isNewerBuild("abc", "def")).toBe(true);
    expect(isNewerBuild("abc", "abc")).toBe(false);
    expect(isNewerBuild("", "def")).toBe(false);
    expect(isNewerBuild(undefined, "def")).toBe(false);
    expect(isNewerBuild("abc", "")).toBe(false);
    expect(isNewerBuild("abc", null)).toBe(false);
  });
});
