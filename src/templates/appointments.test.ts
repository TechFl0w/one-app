import { describe, expect, it } from "vitest";
import { appointments } from "./appointments";

describe("appointments with chair or room rent", () => {
  const build = (extras: string[]) => appointments.build({ name: "Studio", timezone: "UTC" }, { kind: "hair", extras }).blueprint;

  it("adds renters, their rent and a Chair rent page", () => {
    const bp = build(["reminders", "chair_rent"]);
    expect(bp.tables.map((t) => t.id)).toEqual(expect.arrayContaining(["tbl_renters", "tbl_rent"]));
    const rent = bp.pages.find((p) => p.id === "pg_rent");
    expect(rent?.label).toBe("Chair rent");
    expect(rent?.layout.blocks.map((b) => b.source?.table)).toEqual(expect.arrayContaining(["tbl_rent", "tbl_renters"]));
    // Bookings stay as they were.
    expect(bp.tables.find((t) => t.id === "tbl_bookings")?.fields.some((f) => f.id === "fld_client")).toBe(true);
  });

  it("leaves them out unless asked", () => {
    const bp = build(["reminders"]);
    expect(bp.tables.some((t) => t.id === "tbl_rent")).toBe(false);
    expect(bp.pages.some((p) => p.id === "pg_rent")).toBe(false);
  });
});
