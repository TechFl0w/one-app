import { describe, expect, it } from "vitest";
import { cleanVin, fillFromScan, pickKind, pinYear, readPlateAnswer, readVpic, scanTargets, vinCheckOk, vpicMismatch, type ScanField } from "./plateScan";

const UNIT_TYPES = [
  { id: "opt_semi_tractor", label: "Semi tractor" },
  { id: "opt_trailer", label: "Trailer" },
  { id: "opt_grain_truck", label: "Grain truck" },
  { id: "opt_tractor", label: "Tractor" },
  { id: "opt_loader", label: "Loader" },
  { id: "opt_other", label: "Other" },
];

// A heavy duty shop's Units (mechanics template plus the shop's own fields).
const UNITS: ScanField[] = [
  { id: "fld_v_plate", label: "Plate", type: "text" },
  { id: "fld_v_model", label: "Make & model", type: "text" },
  { id: "fld_v_year", label: "Year", type: "number" },
  { id: "fld_v_owner", label: "Owner", type: "link" },
  { id: "fld_v_vin", label: "VIN", type: "text" },
  { id: "fld_v_photo", label: "Photo", type: "file" },
  { id: "fld_v_jobs", label: "Visits", type: "rollup" },
  { id: "fld_unit_type", label: "Unit type", type: "choice", options: UNIT_TYPES },
  { id: "fld_engine_hours", label: "Engine hours", type: "number" },
];

// The farm module's Equipment.
const EQUIPMENT: ScanField[] = [
  { id: "fld_eq_name", label: "Name", type: "text" },
  { id: "fld_eq_make", label: "Make", type: "text" },
  { id: "fld_eq_model", label: "Model", type: "text" },
  { id: "fld_eq_year", label: "Model year", type: "number" },
  { id: "fld_eq_serial", label: "Serial number", type: "text" },
  { id: "fld_eq_bought", label: "Bought in", type: "number" },
  { id: "fld_eq_notes", label: "Notes", type: "long_text" },
];

const plate = (p: Partial<ReturnType<typeof readPlateAnswer>> = {}) => ({ ...readPlateAnswer({}), readable: true, ...p });

describe("scanTargets", () => {
  it("finds a unit's VIN and the fields a scan fills, by label", () => {
    expect(scanTargets(UNITS)).toEqual({ identifier: "fld_v_vin", makeModel: "fld_v_model", year: "fld_v_year", kind: "fld_unit_type" });
  });
  it("works for farm equipment with a serial number, separate make and model, not the year it was bought", () => {
    expect(scanTargets(EQUIPMENT)).toEqual({ identifier: "fld_eq_serial", make: "fld_eq_make", model: "fld_eq_model", year: "fld_eq_year", notes: "fld_eq_notes" });
  });
  it("is off for tables without a VIN or serial field", () => {
    expect(scanTargets([{ id: "fld_c_name", label: "Name", type: "text" }, { id: "fld_c_pin", label: "Spinner", type: "text" }])).toBeNull();
  });
  it("leaves an engine hours number alone but fills an engine text field", () => {
    expect(scanTargets([...UNITS, { id: "fld_engine", label: "Engine", type: "text" }])?.engine).toBe("fld_engine");
  });
});

describe("VINs", () => {
  it("checks a North American VIN's check digit", () => {
    expect(vinCheckOk("1M8GDM9AXKP042788")).toBe(true);
    expect(vinCheckOk("1M8GDM9A1KP042788")).toBe(false);
    expect(vinCheckOk("WDB1240821A123456")).toBeNull();
    expect(vinCheckOk("SHORT")).toBe(false);
  });
  it("reads O, Q and I as the digits a VIN uses", () => {
    expect(cleanVin("1m8 gdm9-axkp O42788")).toBe("1M8GDM9AXKP042788");
  });
});

describe("readPlateAnswer", () => {
  it("cleans the model's answer and drops impossible years", () => {
    const r = readPlateAnswer({ readable: true, identifier: " 1fuj gld5 ", identifierKind: "vin", make: "Freightliner", model: "Cascadia", year: 3000, machineType: "semi tractor", engine: "", otherText: "" });
    expect(r).toMatchObject({ identifier: "1FUJGLD5", identifierKind: "vin", year: null, make: "Freightliner" });
  });
  it("treats nonsense as unreadable", () => {
    expect(readPlateAnswer("nope")).toMatchObject({ readable: false, identifier: "", identifierKind: "unknown" });
  });
});

describe("readVpic", () => {
  it("keeps what a unit's record uses", () => {
    const d = readVpic({ Results: [{ Make: "FREIGHTLINER", Model: "Cascadia", Series: "126", ModelYear: "2019", VehicleType: "TRUCK", BodyClass: "Truck-Tractor", GVWR: "Class 8: 33,001 lb and above", EngineManufacturer: "DETROIT", EngineModel: "DD15", DisplacementL: "14.8", ErrorCode: "0" }] });
    expect(d).toMatchObject({ make: "Freightliner", model: "Cascadia", series: "126", year: 2019, engine: "Detroit DD15, 14.8 L", gvwr: "Class 8 (33,001 lb and over)", errorCode: "0" });
  });
  it("is null for an empty decode", () => {
    expect(readVpic({ Results: [{ Make: "", Model: "", ModelYear: "", ErrorCode: "11" }] })).toBeNull();
    expect(readVpic({})).toBeNull();
  });
});

describe("everything the VIN lookup knows", () => {
  // Daan's sticker: 2HSFBAER1XC069890, as NHTSA vPIC decoded it on Dec 30, 2026.
  const sticker = { Make: "INTERNATIONAL", Manufacturer: "NAVISTAR CANADA, INC.", Model: "F-9370", Series: "Cab D 118 BBC", ModelYear: "1999", VehicleType: "TRUCK", BodyClass: "Truck-Tractor", GVWR: "Class 8: 33,001 lb and above (14,969 kg and above)", EngineManufacturer: "Cummins", EngineCylinders: "6", DisplacementL: "14.010939720", FuelTypePrimary: "Diesel", DriveType: "6x4", BrakeSystemType: "Air", PlantCity: "CHATHAM", PlantState: "ONTARIO", PlantCountry: "CANADA", ErrorCode: "0" };
  it("decodes engine, GVWR, drive, brakes, fuel and where it was built", () => {
    expect(readVpic({ Results: [sticker] })).toMatchObject({ make: "International", model: "F-9370", series: "Cab D 118 BBC", year: 1999, engine: "Cummins, 14.0 L, 6 cyl, diesel", gvwr: "Class 8 (33,001 lb and over)", drive: "6x4", brakes: "Air", fuel: "Diesel", builtBy: "Navistar Canada, Chatham, Ontario, Canada" });
  });
  it("lists what a unit has no field for, so the form can add the fields", () => {
    const r = fillFromScan(scanTargets(UNITS)!, UNITS, plate({ identifier: "2HSFBAER1XC069890", identifierKind: "vin" }), readVpic({ Results: [sticker] }));
    expect(r.values).toMatchObject({ fld_v_vin: "2HSFBAER1XC069890", fld_v_model: "International F-9370 Cab D 118 BBC", fld_v_year: 1999, fld_unit_type: "opt_semi_tractor" });
    expect(r.missing?.map((m) => m.label)).toEqual(["Engine", "GVWR", "Drive", "Brakes", "Fuel", "Built by"]);
  });
  it("fills those details into fields that are there, whatever they're called", () => {
    const fields = [...UNITS, { id: "f1", label: "Engine", type: "text" }, { id: "f2", label: "Gross vehicle weight", type: "text" }, { id: "f3", label: "Drive type", type: "text" }, { id: "f4", label: "Brake system", type: "text" }, { id: "f5", label: "Fuel", type: "text" }, { id: "f6", label: "Built by", type: "text" }];
    const r = fillFromScan(scanTargets(fields)!, fields, plate({ identifier: "2HSFBAER1XC069890", identifierKind: "vin" }), readVpic({ Results: [sticker] }));
    expect(r.values).toMatchObject({ f1: "Cummins, 14.0 L, 6 cyl, diesel", f2: "Class 8 (33,001 lb and over)", f3: "6x4", f4: "Air", f5: "Diesel", f6: "Navistar Canada, Chatham, Ontario, Canada" });
    expect(r.missing).toBeUndefined();
  });
  it("never mistakes engine hours or a fuel card for these", () => {
    const t = scanTargets([...UNITS, { id: "fc", label: "Fuel card", type: "text" }])!;
    expect(t.engine).toBeUndefined();
    expect(t.fuel).toBeUndefined();
  });
});

describe("pickKind", () => {
  it("maps what vPIC and plates say to the shop's own unit types", () => {
    expect(pickKind(UNIT_TYPES, ["Truck-Tractor", "TRUCK", ""])).toBe("opt_semi_tractor");
    expect(pickKind(UNIT_TYPES, ["Trailer", "TRAILER", ""])).toBe("opt_trailer");
    expect(pickKind(UNIT_TYPES, ["", "", "wheel loader"])).toBe("opt_loader");
    expect(pickKind(UNIT_TYPES, ["", "", "tractor"])).toBe("opt_tractor");
    expect(pickKind(UNIT_TYPES, ["", "", "grain truck"])).toBe("opt_grain_truck");
  });
  it("leaves it blank when nothing fits", () => {
    expect(pickKind(UNIT_TYPES, ["", "", "boat"])).toBeUndefined();
    expect(pickKind(UNIT_TYPES, ["", "", ""])).toBeUndefined();
  });
});

describe("fillFromScan", () => {
  const units = scanTargets(UNITS)!;
  it("fills a truck from its decoded VIN", () => {
    const decoded = readVpic({ Results: [{ Make: "FREIGHTLINER", Model: "Cascadia", ModelYear: "2019", VehicleType: "TRUCK", BodyClass: "Truck-Tractor", ErrorCode: "0" }] });
    const r = fillFromScan(units, UNITS, plate({ identifier: "1M8GDM9AXKP042788", identifierKind: "vin" }), decoded);
    expect(r.values).toEqual({ fld_v_vin: "1M8GDM9AXKP042788", fld_v_model: "Freightliner Cascadia", fld_v_year: 2019, fld_unit_type: "opt_semi_tractor" });
    expect(r.summary).toMatch(/looked it up: 2019 Freightliner Cascadia/);
    expect(r.warning).toBeUndefined();
  });
  it("fills a tractor from what its serial plate shows", () => {
    const r = fillFromScan(units, UNITS, plate({ identifier: "1RW8320RCBD045678", identifierKind: "pin", make: "John Deere", model: "8320R", year: 2011, machineType: "tractor" }), null);
    expect(r.values).toEqual({ fld_v_vin: "1RW8320RCBD045678", fld_v_model: "John Deere 8320R", fld_v_year: 2011, fld_unit_type: "opt_tractor" });
    expect(r.summary).toMatch(/Read the PIN from the plate: 2011 John Deere 8320R/);
  });
  it("warns when a VIN's check digit doesn't add up", () => {
    const r = fillFromScan(units, UNITS, plate({ identifier: "1M8GDM9A1KP042788", identifierKind: "vin" }), null);
    expect(r.warning).toMatch(/check digit/);
  });
  it("says so when no plate was readable", () => {
    const r = fillFromScan(units, UNITS, readPlateAnswer({ readable: false }), null);
    expect(r.values).toEqual({});
    expect(r.summary).toMatch(/Couldn’t read a plate/);
  });
  it("puts plate facts in notes where the table has notes", () => {
    const eq = scanTargets(EQUIPMENT)!;
    const r = fillFromScan(eq, EQUIPMENT, plate({ identifier: "1H0S680SCK0765432", identifierKind: "pin", make: "John Deere", model: "S680", year: 2019, otherText: "Built 03/2019" }), null);
    expect(r.values).toEqual({ fld_eq_serial: "1H0S680SCK0765432", fld_eq_make: "John Deere", fld_eq_model: "S680", fld_eq_year: 2019, fld_eq_notes: "Built 03/2019" });
  });
});

// Daan's five plates (Dec 31, 2026): four John Deere PINs and a Peterbilt door sticker, with what
// NHTSA vPIC answered for each that day.
describe("off-highway PINs and the VIN lookup", () => {
  const units = scanTargets(UNITS)!;
  const now = new Date("2026-12-31T12:00:00Z");
  it("reads the model year from a PIN's 10th character", () => {
    expect(pinYear("1T0324GMHMJ400493", now)).toBe(2021);
    expect(pinYear("1FF250GXCBD608120", now)).toBe(2011);
    expect(pinYear("1DW770GXHCD650540", now)).toBe(2012);
    expect(pinYear("1T0700JXAA0191919", now)).toBe(2010);
    expect(pinYear("1XPXD49X3MD686834", now)).toBe(2021);
    expect(pinYear("1T0324GMHYJ400493", now)).toBe(2000);
    expect(pinYear("T0324GMHMJ400493", now)).toBeNull();
  });
  it("fills a Deere plate's year from its PIN and says where it came from", () => {
    const r = fillFromScan(units, UNITS, plate({ identifier: "1T0324GMHMJ400493", identifierKind: "pin", make: "John Deere", model: "324G", machineType: "skid steer" }), null, now);
    expect(r.values).toEqual({ fld_v_vin: "1T0324GMHMJ400493", fld_v_model: "John Deere 324G", fld_v_year: 2021, fld_unit_type: "opt_loader" });
    expect(r.summary).toMatch(/2021 John Deere 324G \(year from the PIN’s 10th character\)/);
  });
  it("keeps a year the plate prints over the PIN's", () => {
    const r = fillFromScan(units, UNITS, plate({ identifier: "1RW8320RCBD045678", identifierKind: "pin", make: "John Deere", model: "8320R", year: 2012 }), null, now);
    expect(r.values.fld_v_year).toBe(2012);
    expect(r.summary).not.toMatch(/10th character/);
  });
  // vPIC's answer for the 324G's PIN: another maker's trailer.
  const trailRite = readVpic({ Results: [{ Make: "TRAIL-RITE", Manufacturer: "TRAIL-RITE INC", ModelYear: "2021", VehicleType: "TRAILER", ErrorCode: "1,8,400" }] })!;
  it("never takes a lookup that names another maker than the plate", () => {
    expect(vpicMismatch(plate({ make: "John Deere" }), trailRite)).toBe("Trail-Rite");
    const r = fillFromScan(units, UNITS, plate({ identifier: "1T0324GMHMJ400493", identifierKind: "vin", make: "John Deere", model: "324G", machineType: "skid steer" }), trailRite, now);
    expect(r.values).toEqual({ fld_v_vin: "1T0324GMHMJ400493", fld_v_model: "John Deere 324G", fld_v_year: 2021, fld_unit_type: "opt_loader" });
    expect(r.warning).toMatch(/Trail-Rite, which doesn’t match this plate/);
  });
  it("drops a lookup vPIC calls an unregistered maker even when the plate prints none", () => {
    const d = readVpic({ Results: [{ Make: "STOUGHTON TRAILERS", ModelYear: "2012", VehicleType: "TRAILER", ErrorCode: "1,7,400" }] })!;
    expect(vpicMismatch(plate({ make: "" }), d)).toBe("Stoughton Trailers");
  });
  // vPIC's clean answer for the Peterbilt sticker 1XP-XD49X-3-MD686834.
  const peterbilt = { Make: "PETERBILT", Manufacturer: "PETERBILT MOTORS COMPANY", Model: "389", ModelYear: "2021", VehicleType: "TRUCK", BodyClass: "Truck-Tractor", GVWR: "Class 8: 33,001 lb and above (14,969 kg and above)", Note: "GVWR (lbs): 47,001-57,000", EngineManufacturer: "Cummins", EngineModel: "ISX", DisplacementL: "15", EngineCylinders: "6", FuelTypePrimary: "Diesel", DriveType: "6x4", BrakeSystemType: "Air", PlantCity: "DENTON", PlantState: "TEXAS", PlantCountry: "UNITED STATES (USA)", ErrorCode: "0" };
  it("keeps a clean truck decode, with vPIC's narrower GVWR and a tidy plant", () => {
    const d = readVpic({ Results: [peterbilt] })!;
    expect(d).toMatchObject({ make: "Peterbilt", model: "389", year: 2021, engine: "Cummins ISX, 15.0 L, 6 cyl, diesel", gvwr: "Class 8 (47,001-57,000 lb)", builtBy: "Peterbilt Motors Company, Denton, Texas, United States" });
    expect(vpicMismatch(plate({ make: "Peterbilt" }), d)).toBeNull();
    expect(vpicMismatch(plate({ make: "" }), d)).toBeNull();
  });
});
