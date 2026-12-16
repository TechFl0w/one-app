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

describe("appointments with quotes and invoices", () => {
  const build = (extras: string[]) => appointments.build({ name: "Clinic", timezone: "America/Vancouver" }, { kind: "health", extras }).blueprint;

  it("adds quotes, invoices and their pages, with appointment-style terms", () => {
    const bp = build(["reminders", "documents"]);
    expect(bp.tables.map((t) => t.id)).toEqual(expect.arrayContaining(["tbl_quotes", "tbl_quote_lines", "tbl_invoices", "tbl_invoice_lines", "tbl_payments"]));
    expect(bp.pages.map((p) => p.id)).toEqual(expect.arrayContaining(["pg_quotes", "pg_invoices", "pg_r_quote", "pg_r_invoice"]));
    const quote = bp.documents?.find((d) => d.kind === "quote");
    expect(quote?.footer).toBe("Valid for 30 days.");
    expect(quote?.footer).not.toMatch(/deposit/i);
    expect(bp.scheduling?.bookings.table).toBe("tbl_bookings");
  });

  it("leaves them out unless asked", () => {
    const bp = build(["reminders"]);
    expect(bp.documents ?? []).toHaveLength(0);
    expect(bp.pages.some((p) => p.id === "pg_quotes")).toBe(false);
  });
});
