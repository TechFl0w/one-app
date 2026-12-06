import { describe, expect, it } from "vitest";
import { tokenSecondsLeft } from "./token";

const jwt = (payload: object) => `h.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.s`;

describe("tokenSecondsLeft", () => {
  it("reads exp", () => expect(tokenSecondsLeft(jwt({ exp: 1060 }), 1_000_000)).toBe(60));
  it("is negative once expired", () => expect(tokenSecondsLeft(jwt({ exp: 990 }), 1_000_000)).toBe(-10));
  it("is 0 for junk or no exp", () => {
    expect(tokenSecondsLeft("nope")).toBe(0);
    expect(tokenSecondsLeft(jwt({ sub: "u" }))).toBe(0);
  });
});
