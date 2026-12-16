import { describe, expect, it } from "vitest";
import { executeOwnerTool, matchByName } from "./ownerTools";
import { memoryBackend } from "./memoryBackend";
import { demoBlueprint, demoRecords } from "@/demo/salon";

const JANE = "https://lee-chiro.janeapp.com";
const MAI = "00000000-0000-4000-8000-000000000001";

function setup() {
  return memoryBackend({ blueprint: demoBlueprint, records: demoRecords() });
}
const run = (backend: ReturnType<typeof setup>["backend"], input: unknown) => executeOwnerTool("set_booking_link", input, backend, {}, () => "a1");

describe("set_booking_link", () => {
  it("sets the link every Book button opens (\"use my Jane link\")", async () => {
    const { backend, state } = setup();
    const out = await run(backend, { url: "lee-chiro.janeapp.com" });
    expect(out).toMatchObject({ kind: "result", value: { ok: true, link: JANE } });
    expect(state.blueprint.business.bookingUrl).toBe(JANE);
  });

  it("sets one team member's own booking page, found by name", async () => {
    const { backend, state } = setup();
    const out = await run(backend, { url: `${JANE}/#/staff_member/3`, member: "mai" });
    expect(out).toMatchObject({ kind: "result", value: { ok: true, for: "Mai" } });
    expect(state.blueprint.business.bookingUrls).toEqual({ [MAI]: `${JANE}/#/staff_member/3` });
    expect(state.blueprint.business.bookingUrl).toBeUndefined();
    // …and takes it away again.
    await run(backend, { url: null, member: "Mai" });
    expect(state.blueprint.business.bookingUrls).toBeUndefined();
  });

  it("says what's wrong instead of guessing", async () => {
    const { backend, state } = setup();
    expect(await run(backend, { url: "javascript:alert(1)" })).toMatchObject({ kind: "error" });
    expect(await run(backend, { url: JANE, member: "Dr Nobody" })).toMatchObject({ kind: "error", message: expect.stringContaining("Mai") });
    expect(await run(backend, { url: JANE, member: "Mai", service: "Gel manicure" })).toMatchObject({ kind: "error" });
    expect(state.blueprint.business.bookingUrl).toBeUndefined();
  });

  it("finds people by part of their name only when one fits", () => {
    const people = [{ id: "a", name: "Dr. Jenny Lee" }, { id: "b", name: "Dr. Sam Kim" }];
    expect(matchByName(people, "Dr Lee", "team member").id).toBe("a");
    expect(matchByName(people, "b", "team member").id).toBe("b");
    expect(() => matchByName(people, "Dr", "team member")).toThrow(/More than one/);
  });
});
