import { describe, expect, it } from "vitest";
import { TEMPLATES } from "@/templates";
import { resolveSeed } from "@/templates/types";
import { memoryBackend } from "./memoryBackend";
import { executeOwnerTool } from "./ownerTools";
import { readVpic, fillFromScan, readPlateAnswer, scanTargets } from "@/engine/plateScan";
import { checkInPlan, normalId } from "@/engine/checkIn";
import { INTAKE } from "@/modules/features";
import type { RecordRow } from "@/schema/records";

// Daan's sticker, as NHTSA decoded it.
const STICKER = { Make: "INTERNATIONAL", Manufacturer: "NAVISTAR CANADA, INC.", Model: "F-9370", ModelYear: "1999", VehicleType: "TRUCK", BodyClass: "Truck-Tractor", GVWR: "Class 8: 33,001 lb and above (14,969 kg and above)", EngineManufacturer: "Cummins", EngineCylinders: "6", DisplacementL: "14.01", FuelTypePrimary: "Diesel", DriveType: "6x4", BrakeSystemType: "Air", PlantCity: "CHATHAM", PlantState: "ONTARIO", PlantCountry: "CANADA", ErrorCode: "0" };
const VIN = "2HSFBAER1XC069890";

function shop() {
  const built = TEMPLATES.find((t) => t.id === "mechanic")!.build({ name: "Perih Heavy Duty", timezone: "America/Regina" }, { technicians: ["Chris"] });
  const ids = new Map<string, string>();
  let n = 0;
  const records: RecordRow[] = built.seed.map((s) => {
    const id = `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
    const row = { id, tableId: s.table, data: resolveSeed(s.data, ids), createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z" };
    if (s.ref) ids.set(s.ref, id);
    return row;
  });
  const m = memoryBackend({ blueprint: built.blueprint, records }, () => `00000000-0000-4000-9000-${String(++n).padStart(12, "0")}`);
  const reads: string[] = [];
  const backend = {
    ...m.backend,
    files: { uploadPictures: async (items: { name?: string; folder: string }[]) => items.map((it, k) => ({ file: { path: `biz/${it.folder}/p${k}/${it.name ?? "photo"}.jpg`, name: `${it.name ?? "photo"}.jpg`, mime: "image/jpeg" } })) },
    // Only the picture named "plate" shows a VIN; the rest are of the truck.
    readPlate: async (tableId: string, path: string) => {
      reads.push(path);
      const bp = await m.backend.blueprint();
      const fields = bp.tables.find((t) => t.id === tableId)!.fields.map((f) => ({ id: f.id, label: f.label, type: f.type, ...("options" in f ? { options: f.options } : {}) }));
      const plate = path.includes("plate") ? readPlateAnswer({ readable: true, identifier: VIN, identifierKind: "vin", make: "", model: "", year: null, machineType: "", engine: "", otherText: "" }) : readPlateAnswer({ readable: false });
      return fillFromScan(scanTargets(fields)!, fields, plate, path.includes("plate") ? readVpic({ Results: [STICKER] }) : null);
    },
  } as unknown as typeof m.backend;
  return { backend, reads, built, customer: records.find((r) => r.tableId === "tbl_customers")! };
}

const run = (b: unknown, input: unknown) => executeOwnerTool("check_in_unit", input, b as never, {}, () => "a1");

describe("check_in_unit (AI apps)", () => {
  it("finds where a check-in goes in a mechanic shop", () => {
    const plan = checkInPlan(shop().built.blueprint);
    if (typeof plan === "string") throw new Error(plan);
    expect([plan.units.id, plan.idField, plan.jobs?.id, plan.jobUnit?.id, plan.jobCustomer?.id, plan.photos?.id, plan.condition?.id, plan.concern?.id]).toEqual(["tbl_vehicles", "fld_v_vin", "tbl_jobs", "fld_j_vehicle", "fld_j_customer", INTAKE.photos, INTAKE.condition, "fld_j_concern"]);
    expect(normalId(" 2hsf-baer1x c069890 ")).toBe(VIN);
  });

  it("a new unit from a VIN photo: asks for its owner, then adds it with every detail and checks it in", async () => {
    const s = shop();
    const photos = [{ data: "AAAA", name: "front" }, { data: "AAAA", name: "plate" }, { data: "AAAA", name: "dent" }];
    const first = await run(s.backend, { photos, condition: "Dent in the driver door, mud flap missing" });
    if (first.kind !== "result") throw new Error(JSON.stringify(first));
    const v1 = first.value as { done: boolean; needs?: string; photos: { path: string }[]; read?: { identifier: string } };
    expect(v1).toMatchObject({ done: false, needs: "customer", read: { identifier: VIN } });
    // The photos are tried in order until the plate reads.
    expect(s.reads.length).toBe(2);
    const second = await run(s.backend, { photos: v1.photos.map((p) => ({ path: p.path })), customer_id: s.customer.id, condition: "Dent in the driver door, mud flap missing", concern: "Air leak at the rear axle" });
    if (second.kind !== "result") throw new Error(JSON.stringify(second));
    const v2 = second.value as { done: boolean; unit: { id: string; label: string; status: string }; job: { id: string }; added_fields: string[] };
    expect(v2).toMatchObject({ done: true, unit: { status: "added" } });
    expect(v2.added_fields).toEqual(["Engine", "GVWR", "Drive", "Brakes", "Fuel", "Built by"]);
    const unit = await s.backend.getRecord("tbl_vehicles", v2.unit.id);
    expect(unit.data).toMatchObject({ fld_v_vin: VIN, fld_v_model: "International F-9370", fld_v_year: 1999, fld_v_owner: s.customer.id });
    const job = await s.backend.getRecord("tbl_jobs", v2.job.id);
    expect(job.data).toMatchObject({ fld_j_vehicle: v2.unit.id, fld_j_customer: s.customer.id, fld_j_title: "Air leak at the rear axle", [INTAKE.condition]: "Dent in the driver door, mud flap missing" });
    expect((job.data[INTAKE.photos] as unknown[]).length).toBe(3);
  });

  it("a unit already in the app is matched by its VIN, however it was typed", async () => {
    const s = shop();
    const made = await run(s.backend, { vin: VIN, customer_id: s.customer.id, make_job: false });
    if (made.kind !== "result") throw new Error(JSON.stringify(made));
    const unitId = (made.value as { unit: { id: string } }).unit.id;
    const again = await run(s.backend, { vin: "2hsf baer1x c069890", photos: [{ data: "AAAA" }] });
    if (again.kind !== "result") throw new Error(JSON.stringify(again));
    expect(again.value).toMatchObject({ done: true, unit: { id: unitId, status: "matched" }, photos: 1 });
    // And from a photo of the plate, with the customer taken from the unit.
    const byPhoto = await run(s.backend, { photos: [{ data: "AAAA", name: "plate" }] });
    if (byPhoto.kind !== "result") throw new Error(JSON.stringify(byPhoto));
    const v = byPhoto.value as { unit: { id: string; status: string }; job: { id: string } };
    expect(v.unit).toMatchObject({ id: unitId, status: "matched" });
    expect((await s.backend.getRecord("tbl_jobs", v.job.id)).data.fld_j_customer).toBe(s.customer.id);
  });

  it("says what's missing when nothing identifies the unit", async () => {
    const s = shop();
    const out = await run(s.backend, { photos: [{ data: "AAAA", name: "front" }] });
    if (out.kind !== "result") throw new Error(JSON.stringify(out));
    expect(out.value).toMatchObject({ done: false, needs: "unit" });
  });
});
