import type { Blueprint, Field, Table } from "@/schema/blueprint";
import type { FileValue, RecordQuery, RecordRow } from "@/schema/records";
import type { ChangeSet } from "@/schema/changeSet";
import type { CommitResult } from "./commit";
import { cleanVin, scanTargets, type ScanResult } from "./plateScan";
import { recordLabel } from "./blockData";
import { newId } from "./editing";

/**
 * Checking a unit in (heavy duty and mechanic shops): photos of how it came in, a note of damage
 * and missing parts, and the unit itself, found from its VIN or serial number (typed, or read off a
 * photo of the plate) or added when it's new. It makes a job in "Checked in" with the photos and
 * the note. The same steps run from the app and from an AI app (MCP), so both end up the same.
 */

type Link = Extract<Field, { type: "link" }>;
const isLink = (f: Field | undefined): f is Link => f?.type === "link";

export interface CheckInPlan {
  units: Table;
  /** The VIN / serial number field. */
  idField: string;
  /** The unit's required link to its owner (a customer), if it has one. */
  owner?: Link;
  jobs?: Table;
  jobUnit?: Link;
  jobCustomer?: Link;
  title?: Field;
  photos?: Field;
  condition?: Field;
  concern?: Field;
  stage?: { field: string; option: string };
}

/** Where a check-in goes in this app: the unit list (it has a VIN or serial field) and the jobs on it. */
export function checkInPlan(bp: Blueprint): CheckInPlan | string {
  const scannable = bp.tables.filter((t) => scanTargets(t.fields.map((f) => ({ id: f.id, label: f.label, type: f.type }))));
  // The unit list is the one jobs point at (Units / Vehicles / Equipment), else the only scannable one.
  const withJobs = scannable.find((t) => bp.tables.some((j) => j.id !== t.id && j.fields.some((f) => isLink(f) && f.to === t.id && !f.multiple && j.fields.some((x) => x.type === "file"))));
  const units = withJobs ?? (scannable.length === 1 ? scannable[0] : undefined);
  if (!units) return "This app has no list of units with a VIN or serial number field to check in.";
  const idField = scanTargets(units.fields.map((f) => ({ id: f.id, label: f.label, type: f.type })))!.identifier;
  const owner = units.fields.find((f): f is Link => isLink(f) && !!f.required && !f.multiple) ?? units.fields.find((f): f is Link => isLink(f) && /owner|customer|client/i.test(f.label));
  const jobs = bp.tables.find((j) => j.id !== units.id && j.fields.some((f) => isLink(f) && f.to === units.id && !f.multiple) && j.fields.some((f) => f.type === "file"));
  if (!jobs) return { units, idField, ...(owner ? { owner } : {}) };
  const jobUnit = jobs.fields.find((f): f is Link => isLink(f) && f.to === units.id && !f.multiple)!;
  const jobCustomer = owner ? jobs.fields.find((f): f is Link => isLink(f) && f.to === owner.to && !f.multiple) : undefined;
  const files = jobs.fields.filter((f) => f.type === "file");
  const photos = files.find((f) => /check.?in|intake|arriv/i.test(f.label)) ?? files.find((f) => "multiple" in f && f.multiple) ?? files[0];
  const longs = jobs.fields.filter((f) => f.type === "long_text");
  const condition = longs.find((f) => /damage|condition|missing/i.test(f.label)) ?? longs.find((f) => /note/i.test(f.label));
  const concern = longs.find((f) => f !== condition && /concern|complaint|request|problem/i.test(f.label));
  const title = jobs.fields.find((f) => f.id === jobs.primaryField && f.type === "text");
  const stageField = jobs.fields.find((f) => f.type === "status" && f.options.some((o) => /checked.?in|arrived|received/i.test(o.label)));
  const stage = stageField && "options" in stageField ? { field: stageField.id, option: stageField.options.find((o) => /checked.?in|arrived|received/i.test(o.label))!.id } : undefined;
  return { units, idField, ...(owner ? { owner } : {}), jobs, jobUnit, ...(jobCustomer ? { jobCustomer } : {}), ...(title ? { title } : {}), ...(photos ? { photos } : {}), ...(condition ? { condition } : {}), ...(concern ? { concern } : {}), ...(stage ? { stage } : {}) };
}

/** A VIN or serial as typed or read: capitals and digits only (a 17-character road VIN gets its usual misreads fixed). */
export function normalId(raw: string): string {
  const s = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return s.length === 17 ? cleanVin(s) : s;
}

export interface CheckInDeps {
  blueprint(): Promise<Blueprint>;
  query(q: RecordQuery): Promise<{ records: RecordRow[]; total: number }>;
  getRecord(tableId: string, id: string): Promise<RecordRow>;
  createRecord(tableId: string, input: Record<string, unknown>): Promise<RecordRow>;
  commitChangeSet(changeSet: ChangeSet, confirmed: boolean): Promise<CommitResult>;
  /** Reads a stored picture as a VIN or serial plate, for this table's fields. */
  readPlate?(tableId: string, path: string): Promise<ScanResult>;
}

export interface CheckInInput {
  /** A unit already in the app. */
  unitId?: string;
  /** A VIN or serial number typed in. */
  identifier?: string;
  /** Stored pictures to read as the plate, tried in order until one reads (the plate photo first if known). */
  platePaths?: string[];
  /** The check-in photos (stored files). */
  photos: FileValue[];
  /** The customer who owns a new unit (and the job's customer). */
  customerId?: string;
  condition?: string;
  concern?: string;
  /** Make a job in Checked in with the photos and note (default true). */
  makeJob?: boolean;
}

export type CheckInOutcome =
  | {
      ok: true;
      unit: { id: string; label: string; status: "given" | "matched" | "added" };
      read?: { identifier: string; summary: string; warning?: string };
      job?: { id: string; label: string };
      addedFields?: string[];
    }
  | { ok: false; needs?: "customer" | "unit"; message: string; read?: { identifier: string; summary: string } };

/** Units with this VIN or serial, however it was typed (spaces, dashes, lower case). */
export async function findUnits(deps: Pick<CheckInDeps, "query">, plan: CheckInPlan, identifier: string): Promise<RecordRow[]> {
  const want = normalId(identifier);
  if (want.length < 4) return [];
  // The last digits narrow it down in the database; the exact match is checked here.
  const { records } = await deps.query({ table: plan.units.id, filters: [{ field: plan.idField, op: "contains", value: want.slice(-6) }], limit: 50 });
  return records.filter((r) => typeof r.data[plan.idField] === "string" && normalId(String(r.data[plan.idField])) === want);
}

export async function checkInUnit(deps: CheckInDeps, input: CheckInInput): Promise<CheckInOutcome> {
  let bp = await deps.blueprint();
  const plan0 = checkInPlan(bp);
  if (typeof plan0 === "string") return { ok: false, message: plan0 };
  let plan = plan0;
  const makeJob = input.makeJob !== false;
  if (makeJob && !plan.jobs) return { ok: false, message: `${plan.units.label} have no jobs list to check them in on.` };

  // 1. The unit: given, else found or added from its VIN / serial.
  let unit: RecordRow | undefined;
  let status: "given" | "matched" | "added" = "given";
  let read: { identifier: string; summary: string; warning?: string } | undefined;
  let scan: ScanResult | undefined;
  if (input.unitId) {
    unit = await deps.getRecord(plan.units.id, input.unitId).catch(() => undefined);
    if (!unit) return { ok: false, needs: "unit", message: `No ${plan.units.label.toLowerCase()} record with that id.` };
  } else {
    let identifier = input.identifier ? normalId(input.identifier) : "";
    if (!identifier && deps.readPlate) {
      for (const path of (input.platePaths ?? []).slice(0, 6)) {
        const r = await deps.readPlate(plan.units.id, path).catch(() => null);
        const id = r ? r.values[plan.idField] : undefined;
        if (r && typeof id === "string" && id) {
          scan = r;
          identifier = normalId(id);
          read = { identifier, summary: r.summary, ...(r.warning ? { warning: r.warning } : {}) };
          break;
        }
      }
    }
    if (!identifier) return { ok: false, needs: "unit", message: "No VIN or serial number found. Send a clear photo of the plate or door sticker, type the number, or give the unit." };
    const found = await findUnits(deps, plan, identifier);
    if (found.length > 1) return { ok: false, needs: "unit", message: `${found.length} ${plan.units.label.toLowerCase()} have ${identifier}: ${found.map((r) => `${recordLabel(plan.units, r)} (${r.id})`).join(", ")}. Say which one.`, ...(read ? { read } : {}) };
    if (found[0]) {
      unit = found[0];
      status = "matched";
    } else {
      // New: needs its owner when the list asks for one.
      if (plan.owner?.required && !input.customerId) return { ok: false, needs: "customer", message: `${identifier} isn't in ${plan.units.label} yet. Which customer owns it? Give their record id and it gets added.`, ...(read ? { read } : {}) };
      const addedFields: string[] = [];
      // The details the lookup found that the list has no field for yet (engine, GVWR…): added first.
      if (scan?.missing?.length) {
        const taken = new Set(bp.tables.flatMap((t) => t.fields.map((f) => f.id)));
        const ops = scan.missing
          .filter((m) => !plan.units.fields.some((f) => f.label.toLowerCase() === m.label.toLowerCase()))
          .map((m) => {
            const id = newId("fld", m.label, taken);
            taken.add(id);
            return { m, field: { id, label: m.label, type: "text" } as Field };
          });
        if (ops.length) {
          const r = await deps.commitChangeSet({ baseVersion: bp.version, source: "ai", summary: `Add ${ops.map((o) => o.m.label).join(", ")} to ${plan.units.label} for VIN scans`, ops: ops.map((o) => ({ op: "addField", tableId: plan.units.id, field: o.field })) }, true);
          if (r.ok) {
            bp = r.blueprint;
            const again = checkInPlan(bp);
            if (typeof again !== "string") plan = again;
            for (const o of ops) scan.values[o.field.id] = o.m.value;
            addedFields.push(...ops.map((o) => o.m.label));
          }
        }
      }
      const values: Record<string, unknown> = { ...(scan?.values ?? {}), [plan.idField]: identifier, ...(plan.owner && input.customerId ? { [plan.owner.id]: plan.owner.multiple ? [input.customerId] : input.customerId } : {}) };
      // A unit's title (plate / unit number) may be required: the VIN stands in until it's changed.
      const primary = plan.units.fields.find((f) => f.id === plan.units.primaryField);
      if (primary && primary.id !== plan.idField && primary.type === "text" && !values[primary.id]) values[primary.id] = identifier;
      unit = await deps.createRecord(plan.units.id, values);
      status = "added";
      if (!makeJob) return { ok: true, unit: { id: unit.id, label: recordLabel(plan.units, unit), status }, ...(read ? { read } : {}), ...(addedFields.length ? { addedFields } : {}) };
      return finish(deps, plan, unit, status, input, read, addedFields);
    }
  }
  if (!makeJob) return { ok: true, unit: { id: unit.id, label: recordLabel(plan.units, unit), status }, ...(read ? { read } : {}) };
  return finish(deps, plan, unit, status, input, read, []);
}

/** 2. The job: Checked in, on this unit and its owner, with the photos, the note and the concern. */
async function finish(deps: CheckInDeps, plan: CheckInPlan, unit: RecordRow, status: "given" | "matched" | "added", input: CheckInInput, read: { identifier: string; summary: string; warning?: string } | undefined, addedFields: string[]): Promise<CheckInOutcome> {
  const jobs = plan.jobs!;
  const ownerVal = plan.owner ? unit.data[plan.owner.id] : undefined;
  const customer = input.customerId ?? (Array.isArray(ownerVal) ? (ownerVal[0] as string | undefined) : typeof ownerVal === "string" ? ownerVal : undefined);
  if (plan.jobCustomer?.required && !customer) return { ok: false, needs: "customer", message: `Which customer is this ${jobs.label.toLowerCase().replace(/s$/, "")} for? The unit has no owner yet.`, ...(read ? { read } : {}) };
  const label = recordLabel(plan.units, unit);
  const title = input.concern?.split(/[.\n]/)[0].trim().slice(0, 80) || `Check-in: ${label}`;
  const multi = plan.photos && "multiple" in plan.photos && plan.photos.multiple;
  const values: Record<string, unknown> = {
    [plan.jobUnit!.id]: unit.id,
    ...(plan.jobCustomer && customer ? { [plan.jobCustomer.id]: customer } : {}),
    ...(plan.title ? { [plan.title.id]: title } : {}),
    ...(plan.stage ? { [plan.stage.field]: plan.stage.option } : {}),
    ...(plan.photos && input.photos.length ? { [plan.photos.id]: multi ? input.photos.slice(0, 100) : input.photos[0] } : {}),
    ...(plan.condition && input.condition ? { [plan.condition.id]: input.condition } : {}),
    ...(plan.concern && input.concern ? { [plan.concern.id]: input.concern } : {}),
  };
  const job = await deps.createRecord(jobs.id, values);
  return { ok: true, unit: { id: unit.id, label, status }, ...(read ? { read } : {}), job: { id: job.id, label: recordLabel(jobs, job) }, ...(addedFields.length ? { addedFields } : {}) };
}
