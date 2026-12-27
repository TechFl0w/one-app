import { describe, expect, it } from "vitest";
import { appointments } from "@/templates/appointments";
import { menuCounts } from "./menuCounts";
import { memoryStore } from "./store";

const person = (i: number, name: string) => ({ id: `00000000-0000-4000-8000-00000000000${i}`, tableId: "tbl_team", data: { fld_name: name }, createdAt: "2026-12-27T00:00:00Z", updatedAt: "2026-12-27T00:00:00Z" });

describe("pages that show once there are enough records (page.showWhen)", () => {
  const bp = appointments.build({ name: "Clinic", timezone: "America/Vancouver" }, { kind: "health", team: ["Dr. A", "Dr. B"] }).blueprint;

  it("keeps the Practitioners page out of the menu with one practitioner", async () => {
    const counts = await menuCounts(bp, memoryStore([person(1, "Dr. A")]));
    expect(counts.pg_team?.hide).toBe(true);
  });

  it("shows it once there are two", async () => {
    const counts = await menuCounts(bp, memoryStore([person(1, "Dr. A"), person(2, "Dr. B")]));
    expect(counts.pg_team?.hide).toBeUndefined();
  });
});
