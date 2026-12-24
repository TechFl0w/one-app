import { describe, expect, it } from "vitest";
import { isSuperAdminWith } from "./superAdminRule";

describe("isSuperAdminWith", () => {
  const envEmails = ["daan@example.com"];
  it("lets in a verified email on the list, any case", () => {
    expect(isSuperAdminWith({ userId: "u1", email: "Daan@Example.com", envEmails, listed: false })).toBe(true);
  });
  it("lets in someone listed in platform_admins", () => {
    expect(isSuperAdminWith({ userId: "u2", email: "", envEmails, listed: true })).toBe(true);
  });
  it("keeps shop owners out", () => {
    expect(isSuperAdminWith({ userId: "u3", email: "owner@shop.com", envEmails, listed: false })).toBe(false);
  });
  it("needs someone signed in", () => {
    expect(isSuperAdminWith({ userId: null, email: "daan@example.com", envEmails, listed: true })).toBe(false);
  });
  it("an empty email never matches an empty list entry", () => {
    expect(isSuperAdminWith({ userId: "u4", email: "", envEmails: [], listed: false })).toBe(false);
  });
});
