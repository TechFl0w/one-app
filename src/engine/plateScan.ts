/**
 * Scan a plate: a photo of a VIN plate (trucks, trailers, cars) or a serial / PIN plate (tractors,
 * loaders, combines and other off-highway machines) fills a unit's record. The AI reads the plate;
 * a 17-character road VIN is then decoded by NHTSA's free vPIC service, which knows what the maker
 * filed (make, model, year, body, engine). Off-highway PINs have no free decoder, so their values
 * come from what the plate itself shows.
 *
 * Works for any table with an identifier field (VIN, serial number, PIN): fields are found by their
 * labels, so a shop's own setup (Units, Equipment, Machines…) gets it without any change.
 */

export interface ScanField {
  id: string;
  label: string;
  type: string;
  options?: { id: string; label: string }[];
}

export interface ScanTargets {
  identifier: string;
  makeModel?: string;
  make?: string;
  model?: string;
  year?: string;
  kind?: string;
  engine?: string;
  notes?: string;
  /** The rest of what a VIN lookup knows, each where the table has a field for it. */
  gvwr?: string;
  drive?: string;
  brakes?: string;
  fuel?: string;
  builtBy?: string;
}

/**
 * The details a VIN lookup gives beyond make, model and year: the field each one goes in, found by
 * its label, and the label a new field gets when the table has none yet (so every detail lands).
 */
export const SPEC_FIELDS = [
  { key: "engine", label: "Engine", match: /\bengine\b(?!.*\b(hours?|hrs|serial|number|no\.?)\b)/i },
  { key: "gvwr", label: "GVWR", match: /\bgvwr\b|gross vehicle weight|weight class|\bgvw\b/i },
  { key: "drive", label: "Drive", match: /\bdrive(\s*type|line|train)?\b|axle config/i },
  { key: "brakes", label: "Brakes", match: /\bbrakes?\b/i },
  { key: "fuel", label: "Fuel", match: /\bfuel\b(?!.*\b(level|card|cost|used)\b)/i },
  { key: "builtBy", label: "Built by", match: /\bbuilt\b|\bplant\b|assembled|manufactured (by|in)/i },
] as const;
export type SpecKey = (typeof SPEC_FIELDS)[number]["key"];

const IDENTIFIER = /\b(vin|serial|pin|chassis|frame)\b|vehicle identification|serial number|s\/n/i;
const TEXTY = new Set(["text"]);

/** The fields a scan fills in this table, or null when it has no VIN / serial field. */
export function scanTargets(fields: ScanField[]): ScanTargets | null {
  const usable = fields.filter((f) => !["rollup", "formula"].includes(f.type));
  const identifier = usable.find((f) => TEXTY.has(f.type) && IDENTIFIER.test(f.label));
  if (!identifier) return null;
  const text = usable.filter((f) => TEXTY.has(f.type) && f.id !== identifier.id);
  const makeModel = text.find((f) => /make/i.test(f.label) && /model/i.test(f.label));
  const make = makeModel ? undefined : text.find((f) => /^\s*(make|manufacturer|brand)\s*$/i.test(f.label));
  const model = makeModel ? undefined : text.find((f) => /^\s*model\s*$/i.test(f.label));
  const year = usable.find((f) => f.type === "number" && /\byear\b/i.test(f.label) && !/bought|purchase|sold/i.test(f.label));
  const kind = usable.find((f) => (f.type === "choice" || f.type === "status") && /\b(type|kind|class|category)\b/i.test(f.label) && (f.options?.length ?? 0) > 0);
  const notes = usable.find((f) => f.type === "long_text" && /\bnotes?\b/i.test(f.label));
  const specs: Partial<Record<SpecKey, string>> = {};
  for (const spec of SPEC_FIELDS) {
    const f = text.find((x) => x.id !== makeModel?.id && x.id !== make?.id && x.id !== model?.id && !Object.values(specs).includes(x.id) && spec.match.test(x.label));
    if (f) specs[spec.key] = f.id;
  }
  return {
    identifier: identifier.id,
    ...(makeModel ? { makeModel: makeModel.id } : {}),
    ...(make ? { make: make.id } : {}),
    ...(model ? { model: model.id } : {}),
    ...(year ? { year: year.id } : {}),
    ...(kind ? { kind: kind.id } : {}),
    ...(notes ? { notes: notes.id } : {}),
    ...specs,
  };
}

// ---------- VIN ----------

const TRANSLIT: Record<string, number> = {
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9,
};
const WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

/** A road VIN as printed: 17 characters, no I, O or Q (read as 1, 0, 0), no spaces or dashes. */
export function cleanVin(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]/g, "").replace(/[OQ]/g, "0").replace(/I/g, "1");
}

export const looksLikeVin = (v: string) => /^[A-HJ-NPR-Z0-9]{17}$/.test(v);

/** North American VINs (first character 1–5) carry a check digit in position 9. */
export function vinCheckOk(vin: string): boolean | null {
  if (!looksLikeVin(vin)) return false;
  if (!/^[1-5]/.test(vin)) return null;
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    const c = vin[i];
    const n = /\d/.test(c) ? Number(c) : TRANSLIT[c];
    if (n === undefined) return false;
    sum += n * WEIGHTS[i];
  }
  const check = sum % 11;
  return vin[8] === (check === 10 ? "X" : String(check));
}

/**
 * The model year in a 17-character PIN or VIN: the 10th character, on the same 30-year letter and
 * digit cycle (A = 1980 or 2010 … Y = 2000 or 2030, 1–9 = 2001–2009 or 2031–2039). Off-highway
 * PINs (John Deere, Case, Cat…) use it too, and no free service decodes them, so this is how a
 * plate that prints no year still gets one. The latest year not past next year wins.
 */
const YEAR_CODES = "ABCDEFGHJKLMNPRSTVWXY123456789";
export function pinYear(id: string, now = new Date()): number | null {
  if (!looksLikeVin(id)) return null;
  const i = YEAR_CODES.indexOf(id[9]);
  if (i < 0) return null;
  const limit = now.getUTCFullYear() + 1;
  let year = 1980 + i;
  while (year + 30 <= limit) year += 30;
  return year <= limit ? year : null;
}

// ---------- what the AI reads ----------

export interface PlateReading {
  readable: boolean;
  identifier: string;
  identifierKind: "vin" | "pin" | "serial" | "unknown";
  make: string;
  model: string;
  year: number | null;
  machineType: string;
  engine: string;
  otherText: string;
}

export const PLATE_PROMPT = `You read photos of identification plates and stickers on vehicles and machines for a repair shop: VIN plates and door-jamb stickers on trucks, trailers and cars, and serial or PIN plates on tractors, loaders, combines, excavators and other equipment.
Read only what is printed. Never guess a character you can't see: if the identifier isn't fully legible, give what you can read and set readable to false.
- identifier: the VIN, PIN or serial number exactly as printed, without spaces.
- identifierKind: "vin" for a 17-character road vehicle VIN, "pin" for a 17-character off-highway product identification number, "serial" for any other serial number, "unknown" if none.
- make, model, year (model year or year of manufacture), engine (engine maker and model if printed): only when printed on the plate, else "".
- machineType: what kind of unit this is, in a few plain words (semi tractor, trailer, pickup, grain truck, tractor, wheel loader, combine…), from the plate's words or the photo; "" if you can't tell.
- otherText: other useful printed facts in one short line (GVWR, axle ratings, paint code, build date), or "".
If the photo shows no plate or sticker, set readable to false and leave the rest empty.`;

export const PLATE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["readable", "identifier", "identifierKind", "make", "model", "year", "machineType", "engine", "otherText"],
  properties: {
    readable: { type: "boolean" },
    identifier: { type: "string" },
    identifierKind: { type: "string", enum: ["vin", "pin", "serial", "unknown"] },
    make: { type: "string" },
    model: { type: "string" },
    year: { type: ["integer", "null"] },
    machineType: { type: "string" },
    engine: { type: "string" },
    otherText: { type: "string" },
  },
} as const;

const str = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");

/** The model's answer, checked: anything malformed becomes "unreadable". */
export function readPlateAnswer(raw: unknown): PlateReading {
  const r = (raw ?? {}) as Record<string, unknown>;
  const kind = ["vin", "pin", "serial", "unknown"].includes(String(r.identifierKind)) ? (r.identifierKind as PlateReading["identifierKind"]) : "unknown";
  const year = typeof r.year === "number" && Number.isInteger(r.year) && r.year >= 1900 && r.year <= 2100 ? r.year : null;
  return {
    readable: r.readable === true,
    identifier: str(r.identifier, 40).replace(/\s/g, "").toUpperCase(),
    identifierKind: kind,
    make: str(r.make, 60),
    model: str(r.model, 80),
    year,
    machineType: str(r.machineType, 60),
    engine: str(r.engine, 80),
    otherText: str(r.otherText, 200),
  };
}

// ---------- NHTSA vPIC ----------

export interface VinDecode {
  make: string;
  model: string;
  series: string;
  year: number | null;
  vehicleType: string;
  bodyClass: string;
  gvwr: string;
  engine: string;
  drive: string;
  brakes: string;
  fuel: string;
  builtBy: string;
  /** vPIC's own error code: "0" is a clean decode; "1" (check digit) and others mean doubt. */
  errorCode: string;
}

const titleCase = (s: string) => (s && s === s.toUpperCase() ? s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : s);

/** The first row of vPIC's DecodeVinValues answer, trimmed to what a unit's record uses. */
export function readVpic(json: unknown): VinDecode | null {
  const row = ((json as { Results?: unknown[] })?.Results ?? [])[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  const s = (k: string) => (typeof row[k] === "string" ? (row[k] as string).trim() : "");
  const yearNum = Number(s("ModelYear"));
  const litres = Number(s("DisplacementL"));
  const cylinders = Number(s("EngineCylinders"));
  const fuel = s("FuelTypePrimary");
  const engineParts = [
    [titleCase(s("EngineManufacturer")), s("EngineModel")].filter(Boolean).join(" "),
    litres > 0 ? `${litres.toFixed(1)} L` : "",
    cylinders > 0 ? `${cylinders} cyl` : "",
    s("EngineHP") ? `${Math.round(Number(s("EngineHP")))} hp` : "",
    fuel ? fuel.toLowerCase() : "",
  ].filter(Boolean);
  // "UNITED STATES (USA)" → "United States"
  const plant = [titleCase(s("PlantCity")), titleCase(s("PlantState")), titleCase(s("PlantCountry").replace(/\s*\([^)]*\)\s*$/, ""))].filter(Boolean).join(", ");
  // vPIC often narrows the weight class in its note: "GVWR (lbs): 47,001-57,000".
  const gvwrRange = /GVWR\s*\(lbs?\)\s*:\s*([\d,]+\s*-\s*[\d,]+)/i.exec(s("Note"))?.[1]?.replace(/\s+/g, "");
  const gvwrClass = shortGvwr(s("GVWR"));
  const gvwr = gvwrRange ? `${/^Class\s*\w+/i.exec(gvwrClass)?.[0] ?? "GVWR"} (${gvwrRange} lb)` : gvwrClass;
  const maker = shortMaker(s("Manufacturer"));
  const out: VinDecode = {
    make: titleCase(s("Make")),
    model: s("Model"),
    series: s("Series"),
    year: Number.isInteger(yearNum) && yearNum >= 1900 ? yearNum : null,
    vehicleType: s("VehicleType"),
    bodyClass: s("BodyClass"),
    gvwr,
    engine: engineParts.join(", "),
    drive: s("DriveType"),
    brakes: s("BrakeSystemType"),
    fuel,
    builtBy: [maker, plant].filter(Boolean).join(", "),
    errorCode: s("ErrorCode") || "0",
  };
  return out.make || out.model || out.year ? out : null;
}

/** "NAVISTAR CANADA, INC." → "Navistar Canada" (the company, without its legal suffix). */
function shortMaker(m: string): string {
  return titleCase(m.replace(/[,.]?\s*\b(inc|llc|ltd|limited|corp|corporation|co|gmbh|s\.?a)\b\.?/gi, "").replace(/[,\s]+$/, "").trim());
}

/** "Class 8: 33,001 lb and above (14,969 kg and above)" → "Class 8 (33,001 lb and over)". */
function shortGvwr(g: string): string {
  const m = /^(Class\s*\w+)\s*:\s*([^(]+?)\s*(\(|$)/i.exec(g);
  return m ? `${m[1]} (${m[2].replace(/\babove\b/i, "over").trim()})` : g;
}

/** vPIC treats "0" as clean; a list that includes "1" means the check digit failed. */
export const vpicClean = (d: VinDecode) => d.errorCode.split(/[,\s]+/).every((c) => c === "0" || c === "");

// ---------- filling the form ----------

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);

/** Picks the choice option that fits the unit (Semi tractor for a truck-tractor, Loader for a wheel loader). */
export function pickKind(options: { id: string; label: string }[], hints: string[]): string | undefined {
  const text = hints.join(" ").toLowerCase();
  if (!text.trim()) return undefined;
  const has = (re: RegExp) => re.test(text);
  // Common equivalents: what vPIC and plates say → what shops call it.
  const wants: { re: RegExp; label: RegExp }[] = [
    { re: /truck-?tractor|semi|tractor unit|class 8/, label: /semi|tractor unit|truck tractor|highway tractor/ },
    { re: /trailer/, label: /trailer/ },
    { re: /grain truck|tandem|straight truck|dump/, label: /grain truck|straight truck|dump|tandem/ },
    { re: /loader|skid steer/, label: /loader|skid/ },
    { re: /combine|harvester/, label: /combine|harvester/ },
    { re: /excavator/, label: /excavator/ },
    { re: /\btractor\b/, label: /^tractor$|farm tractor|ag tractor/ },
    { re: /pickup|light duty|passenger|multipurpose/, label: /pickup|light|car|passenger/ },
    { re: /bus/, label: /bus/ },
  ];
  for (const w of wants) {
    if (!has(w.re)) continue;
    const hit = options.find((o) => w.label.test(o.label.toLowerCase()));
    if (hit) return hit.id;
  }
  // Otherwise an option whose own words all appear in what we know.
  const t = new Set(words(text));
  const scored = options
    .map((o) => ({ o, w: words(o.label).filter((x) => x !== "other") }))
    .filter((x) => x.w.length && x.w.every((w) => t.has(w) || t.has(w.replace(/s$/, ""))))
    .sort((a, b) => b.w.length - a.w.length);
  return scored[0]?.o.id;
}

export interface ScanResult {
  /** Field id → value to put in the form (the owner reviews before saving). */
  values: Record<string, string | number>;
  /** One plain line for the owner: what was read and from where. */
  summary: string;
  /** Doubt worth a look (a character that didn't check out, a plate only partly readable). */
  warning?: string;
  /** Details the lookup found that this table has no field for yet: the form adds the fields and fills them. */
  missing?: { key: SpecKey; label: string; value: string }[];
}

/** What goes into the form, from the plate and (for a road VIN) vPIC's decode. Empty values stay out. */
/**
 * A vPIC answer that belongs to some other maker. Off-highway PINs share the VIN layout, and NHTSA
 * hands some of their first three characters to road makers (a John Deere 1T0… PIN comes back as a
 * Trail-Rite trailer), so a decode whose maker the plate contradicts, or that vPIC itself calls
 * invalid characters or an unregistered maker, is not used.
 */
export function vpicMismatch(plate: PlateReading, d: VinDecode): string | null {
  const codes = d.errorCode.split(/[,\s]+/);
  if (codes.includes("400") || codes.includes("7")) return d.make || "an unknown maker";
  const norm = (x: string) => words(x).filter((w) => !["motors", "motor", "company", "co", "inc", "trucks", "truck", "corp"].includes(w));
  const printed = norm(plate.make);
  if (!printed.length || !d.make) return null;
  const found = new Set(norm(`${d.make} ${d.builtBy}`));
  return printed.some((w) => found.has(w)) ? null : d.make;
}

export function fillFromScan(targets: ScanTargets, fields: ScanField[], plate: PlateReading, lookup: VinDecode | null, now = new Date()): ScanResult {
  const values: Record<string, string | number> = {};
  const wrongMaker = lookup ? vpicMismatch(plate, lookup) : null;
  const decoded = wrongMaker ? null : lookup;
  // No year printed and none from a lookup: a 17-character PIN or VIN still carries it.
  const idYear = !decoded?.year && !plate.year && plate.identifierKind !== "serial" ? pinYear(plate.identifier, now) : null;
  const year = decoded?.year ?? plate.year ?? idYear;
  const set = (id: string | undefined, v: string | number | null | undefined) => {
    if (id && v !== null && v !== undefined && v !== "") values[id] = v;
  };
  const id = plate.identifier;
  set(targets.identifier, id);
  const make = decoded?.make || plate.make;
  const model = decoded?.model ? [decoded.model, decoded.series].filter(Boolean).join(" ") : plate.model;
  if (targets.makeModel) set(targets.makeModel, [make, model].filter(Boolean).join(" "));
  set(targets.make, make);
  set(targets.model, model);
  set(targets.year, year);
  // Engine, GVWR, drive, brakes, fuel and where it was built: into their fields, or listed as
  // missing so the form can add the fields (nothing the lookup found is dropped).
  const missing: NonNullable<ScanResult["missing"]> = [];
  for (const spec of SPEC_FIELDS) {
    const value = spec.key === "engine" ? decoded?.engine || plate.engine : decoded?.[spec.key] ?? "";
    if (!value) continue;
    if (targets[spec.key]) set(targets[spec.key], value);
    else missing.push({ key: spec.key, label: spec.label, value });
  }
  if (targets.kind) {
    const f = fields.find((x) => x.id === targets.kind);
    const pick = f?.options ? pickKind(f.options, [decoded?.bodyClass ?? "", decoded?.vehicleType ?? "", plate.machineType]) : undefined;
    set(targets.kind, pick);
  }
  const extra = [decoded?.gvwr && !targets.gvwr ? `GVWR ${decoded.gvwr}` : "", plate.otherText].filter(Boolean).join(". ");
  if (targets.notes && extra) set(targets.notes, extra.slice(0, 500));

  const what = [year, make, model].filter(Boolean).join(" ");
  const kindWord = plate.identifierKind === "vin" ? "VIN" : plate.identifierKind === "pin" ? "PIN" : "serial number";
  let summary: string;
  if (!plate.readable && !id) summary = "Couldn’t read a plate in that photo. Try again closer, with the whole plate in view and no glare.";
  else if (decoded) summary = `Read the VIN and looked it up: ${what || "no details found"}. Check the values, then save.`;
  else if (what) summary = `Read the ${kindWord} from the plate: ${what}${idYear ? ` (year from the ${kindWord}’s 10th character)` : ""}. Check the values, then save.`;
  else summary = `Read the ${kindWord} from the plate. Add the make and model yourself; this plate doesn’t show them.`;
  let warning: string | undefined;
  if (wrongMaker) warning = `The VIN lookup says ${wrongMaker}, which doesn’t match this plate, so only what the plate shows was filled.`;
  else if (plate.identifierKind === "vin" && looksLikeVin(id) && vinCheckOk(id) === false) warning = "The VIN’s check digit doesn’t add up, so a character may be misread. Compare it with the plate.";
  else if (decoded && !vpicClean(decoded)) warning = "The VIN lookup had doubts about this VIN. Compare it with the plate.";
  else if (!plate.readable && id) warning = "Part of the plate was hard to read. Compare the number with the plate.";
  return { values, summary, ...(warning ? { warning } : {}), ...(missing.length ? { missing } : {}) };
}
