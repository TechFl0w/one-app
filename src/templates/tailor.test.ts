import { describe, expect, it } from "vitest";
import { Blueprint } from "@/schema/blueprint";
import { decodePlan, encodePlan } from "@/engine/planCode";
import { templateById } from ".";
import { applyTailoring, cleanSuggestions, cleanTailoring, previewRecords } from "./tailor";

const salon = () => templateById("appointments")!.build({ name: "Studio", timezone: "UTC" }, { kind: "hair" });

describe("shaping the plan to the owner's business", () => {
  it("renames pages and adds a field, and the result is still a valid app", () => {
    const { blueprint } = salon();
    const t = cleanTailoring({ rename: [{ id: "pg_clients", label: "Guests" }], addFields: [{ table: "tbl_clients", label: "Hair type", type: "choice", options: ["Fine", "Thick"] }], dropFields: [], samples: [] }, "appointments")!;
    const out = applyTailoring(blueprint, t, "appointments");
    expect(Blueprint.safeParse(out).success).toBe(true);
    expect(out.pages.find((p) => p.id === "pg_clients")?.label).toBe("Guests");
    expect(out.tables.find((x) => x.id === "tbl_clients")?.fields.some((f) => f.label === "Hair type")).toBe(true);
  });

  it("ignores changes it can't use: unknown ids, bad types, another app's plan", () => {
    const { blueprint } = salon();
    const t = cleanTailoring({ rename: [{ id: "pg_nowhere", label: "X" }], addFields: [{ table: "tbl_clients", label: "Script", type: "formula" }], dropFields: ["tbl_bookings.fld_client"], samples: [] }, "appointments")!;
    expect(t.addFields).toEqual([]);
    const out = applyTailoring(blueprint, t, "appointments");
    // A required link the app needs stays.
    expect(out.tables.find((x) => x.id === "tbl_bookings")?.fields.some((f) => f.id === "fld_client")).toBe(true);
    expect(applyTailoring(blueprint, t, "mechanic")).toEqual(blueprint);
    expect(cleanTailoring(null, "appointments")).toBeNull();
  });

  it("keeps suggestions to real questions and options", () => {
    const tpl = templateById("appointments")!;
    expect(cleanSuggestions([{ question: "services", values: ["Cut", "Colour"] }, { question: "extras", values: ["reviews", "rockets"] }, { question: "nope", values: ["x"] }], tpl)).toEqual({ services: ["Cut", "Colour"], extras: ["reviews"] });
  });

  it("fills the preview with sample records, its own first", () => {
    const { blueprint, seed } = salon();
    const rows = previewRecords(blueprint, seed, [{ table: "tbl_clients", columns: ["Name"], rows: [["Ava Lee"], ["Sam Ortiz"]] }], new Date("2026-12-16T12:00:00Z"));
    expect(rows.some((r) => r.tableId === "tbl_clients" && r.data.fld_name === "Ava Lee")).toBe(true);
    expect(rows.some((r) => r.tableId === "tbl_bookings")).toBe(true);
  });
});

describe("plan codes in the preview's address", () => {
  it("round-trip, and junk is refused", () => {
    const code = encodePlan({ t: "appointments", n: "Studio", tz: "UTC", a: { kind: "hair" }, h: [] });
    expect(decodePlan(code)).toMatchObject({ t: "appointments", n: "Studio" });
    expect(decodePlan("not a plan")).toBeNull();
  });
});
