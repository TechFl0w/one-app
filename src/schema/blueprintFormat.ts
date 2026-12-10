/**
 * Blueprint format versions (launch plan item 17). `version` counts a business's saved changes;
 * `formatVersion` says which shape of blueprint JSON it is. When the shape changes (a field option
 * renamed, a block type split…), bump BLUEPRINT_FORMAT and add one step to UPGRADES that turns the
 * previous format into the new one. Steps are applied in order on every read (Blueprint.parse), so
 * old stored blueprints keep loading; the upgrade job then stores them in the new format.
 *
 * Rules for a step:
 * - pure and idempotent on its input format; never drops a business's data (tables, fields, records'
 *   field ids stay the same — records are keyed by field id and are not rewritten here);
 * - covered by a test with a stored blueprint of the old format (blueprintFormat.test.ts);
 * - SQL that reads blueprint JSON (refresh_record_fields) must understand both formats until the
 *   upgrade job has run everywhere.
 * Undo of a change made in an older format is refused (its stored inverse speaks the old format).
 */

type Json = Record<string, unknown>;

/** The format this code writes. Blueprints without `formatVersion` are format 1. */
export const BLUEPRINT_FORMAT = 1;

/** UPGRADES[n] turns format n into format n + 1. */
export const UPGRADES: Record<number, (bp: Json) => Json> = {};

export class BlueprintFormatError extends Error {}

export const formatOf = (raw: unknown): number => {
  const f = raw && typeof raw === "object" ? (raw as Json).formatVersion : undefined;
  return typeof f === "number" && Number.isInteger(f) && f >= 1 ? f : 1;
};

/** Brings stored blueprint JSON up to BLUEPRINT_FORMAT. Non-objects are passed on for the schema to reject. */
export function upgradeBlueprint(raw: unknown, steps: Record<number, (bp: Json) => Json> = UPGRADES, target = BLUEPRINT_FORMAT): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  let from = formatOf(raw);
  if (from > target) throw new BlueprintFormatError(`This setup was saved by a newer version of Tailor Waves (format ${from}); reload the page.`);
  let bp = raw as Json;
  while (from < target) {
    const step = steps[from];
    if (!step) throw new BlueprintFormatError(`No upgrade from blueprint format ${from}`);
    bp = step(structuredClone(bp));
    from += 1;
  }
  return { ...bp, formatVersion: target };
}
