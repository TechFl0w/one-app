import { describe, expect, it } from "vitest";
import { appointments } from "@/templates/appointments";
import { fillBooking, staffBookingStatus } from "./bookingFill";

const bp = appointments.build({ name: "Van Chiro", timezone: "America/Vancouver" }, { kind: "health", extras: [] }).blueprint;
const sc = bp.scheduling!;
const services: Record<string, Record<string, unknown>> = {
  rec_adjust: { [sc.services.duration]: 30, [sc.services.price!]: 85 },
  rec_first: { [sc.services.duration]: 60, [sc.services.price!]: 120 },
};
const load = async (t: string, id: string) => (t === sc.services.table ? (services[id] ?? null) : null);
const one = async () => ["rec_alexa"];
const two = async () => ["rec_alexa", "rec_sam"];
const B = sc.bookings;

describe("fillBooking", () => {
  it("fills end, amount and the only practitioner on a new booking", async () => {
    const out = await fillBooking(bp, B.table, { [B.start]: "2026-12-17T17:00:00.000Z", [B.service]: "rec_adjust" }, load, { practitioners: one });
    expect(out[B.end]).toBe("2026-12-17T17:30:00.000Z");
    expect(out[B.amount!]).toBe(85);
    expect(out[B.practitioner]).toBe("rec_alexa");
  });

  it("keeps what the write gives and leaves who empty with several on the team", async () => {
    const out = await fillBooking(bp, B.table, { [B.start]: "2026-12-17T17:00:00.000Z", [B.end]: "2026-12-17T18:15:00.000Z", [B.service]: "rec_adjust", [B.amount!]: 60 }, load, { practitioners: two });
    expect(out[B.end]).toBe("2026-12-17T18:15:00.000Z");
    expect(out[B.amount!]).toBe(60);
    expect(out[B.practitioner]).toBeUndefined();
  });

  it("moving a booking keeps its length; another service takes its own; money never changes on edit", async () => {
    const before = { [B.start]: "2026-12-17T17:00:00.000Z", [B.end]: "2026-12-17T17:45:00.000Z", [B.service]: "rec_adjust", [B.practitioner]: "rec_alexa", [B.amount!]: 85 };
    const moved = await fillBooking(bp, B.table, { [B.start]: "2026-12-18T19:00:00.000Z" }, load, { before });
    expect(moved[B.end]).toBe("2026-12-18T19:45:00.000Z");
    expect(B.amount! in moved).toBe(false);
    const swapped = await fillBooking(bp, B.table, { [B.service]: "rec_first" }, load, { before });
    expect(swapped[B.end]).toBe("2026-12-17T18:00:00.000Z");
    expect(B.amount! in swapped).toBe(false);
  });

  it("an old booking with no end gets one on its next save", async () => {
    const before = { [B.start]: "2026-12-17T17:00:00.000Z", [B.service]: "rec_first", [B.practitioner]: "rec_alexa" };
    const out = await fillBooking(bp, B.table, { [B.status]: sc.statuses.completed }, load, { before });
    expect(out[B.end]).toBe("2026-12-17T18:00:00.000Z");
  });

  it("leaves other tables alone", async () => {
    const data = { fld_name: "Jo" };
    expect(await fillBooking(bp, sc.clients.table, data, load)).toEqual(data);
  });

  it("staff bookings start as booked", () => {
    expect(staffBookingStatus(bp, B.table)).toEqual({ [B.status]: sc.statuses.confirmed });
    expect(staffBookingStatus(bp, sc.clients.table)).toBeUndefined();
  });
});
