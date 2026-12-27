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

describe("appointments for a clinic (the Chiro & health clinics module)", () => {
  const build = (kind: string, extras: string[] = ["reminders", "stations"]) => appointments.build({ name: "Spine Clinic", timezone: "America/Vancouver" }, { kind, extras, team: ["Dr. Lee"] });

  it("speaks of practitioners, patients and appointments, with the clinic's own tables", () => {
    const { blueprint: bp, seed } = build("health");
    const label = (id: string) => bp.tables.find((t) => t.id === id)?.label;
    expect([label("tbl_team"), label("tbl_clients"), label("tbl_bookings"), label("tbl_stations")]).toEqual(["Practitioners", "Patients", "Appointments", "Treatment rooms"]);
    expect(bp.tables.map((t) => t.id)).toEqual(expect.arrayContaining(["tbl_fees", "tbl_packages", "tbl_time_off"]));
    const fields = (id: string) => bp.tables.find((t) => t.id === id)!.fields.map((f) => f.id);
    expect(fields("tbl_team")).toEqual(expect.arrayContaining(["fld_type", "fld_title", "fld_bio", "fld_on_website", "fld_email"]));
    expect(fields("tbl_clients")).toEqual(expect.arrayContaining(["fld_date_of_birth", "fld_insurance_provider"]));
    expect(fields("tbl_clients")).not.toContain("fld_vip");
    expect(fields("tbl_bookings")).toEqual(expect.arrayContaining(["fld_visit_type", "fld_package"]));
    expect(bp.pages.map((p) => p.label)).toEqual(expect.arrayContaining(["Patients", "Appointments", "Fees", "Packages"]));
    expect(bp.scheduling?.timeOff).toEqual({ table: "tbl_time_off", who: "fld_off_who", start: "fld_off_start", end: "fld_off_end" });
    expect(seed.filter((s) => s.table === "tbl_stations").map((s) => s.data.fld_name)).toEqual(["Room 1", "Room 2"]);
  });

  it("counts a package's visits from its done appointments", () => {
    const pk = build("health").blueprint.tables.find((t) => t.id === "tbl_packages")!;
    expect(pk.fields.find((f) => f.id === "fld_pk_used")).toMatchObject({ type: "rollup", from: "tbl_bookings", via: "fld_package", agg: "count" });
    expect(pk.fields.find((f) => f.id === "fld_pk_left")).toMatchObject({ type: "formula", expression: "fld_pk_visits - fld_pk_used" });
  });

  it("leaves a salon as it was", () => {
    const bp = build("hair").blueprint;
    expect(bp.tables.find((t) => t.id === "tbl_clients")?.label).toBe("Clients");
    expect(bp.tables.some((t) => t.id === "tbl_fees" || t.id === "tbl_time_off")).toBe(false);
    expect(bp.scheduling?.timeOff).toBeUndefined();
  });
});

describe("a page for the people who take the appointments", () => {
  it("adds a Team page that shows once there are two people", () => {
    const bp = appointments.build({ name: "Studio", timezone: "UTC" }, { kind: "hair", team: ["Ana", "Ben"] }).blueprint;
    const team = bp.pages.find((p) => p.id === "pg_team");
    expect(team?.label).toBe("Team");
    expect(team?.showWhen).toEqual({ table: "tbl_team", atLeast: 2 });
    expect(team?.layout.blocks[0].source?.table).toBe("tbl_team");
  });

  it("calls it Practitioners in a clinic, with their type and website switch", () => {
    const bp = appointments.build({ name: "Clinic", timezone: "UTC" }, { kind: "health", team: ["Dr. A", "Dr. B", "Dr. C"] }).blueprint;
    const team = bp.pages.find((p) => p.id === "pg_team");
    expect(team?.label).toBe("Practitioners");
    expect(team?.layout.blocks[0].options?.columns).toEqual(expect.arrayContaining(["fld_type", "fld_on_website"]));
  });
});
