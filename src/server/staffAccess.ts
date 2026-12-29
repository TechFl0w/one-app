import "server-only";
import { requireRole } from "./access";
import { commitChangeSet, getCurrentBlueprint } from "./blueprints";
import { STAFF_ACCESS, staffAccessSummary, type StaffAccess, type StaffAccessSummary } from "@/engine/staffAccess";
import type { Operation } from "@/schema/changeSet";

/**
 * Settings › Team › What staff can see (server side). Owners and admins choose, per table, what
 * staff can do and which fields are kept from them; it's part of the setup (a change set, with
 * undo), and the database enforces it (supabase/migrations/20270203000000_staff_access.sql).
 */

export async function loadStaffAccess(businessId: string): Promise<StaffAccessSummary> {
  const { supabase } = await requireRole(businessId, ["owner", "admin"]);
  return staffAccessSummary(await getCurrentBlueprint(supabase, businessId));
}

export interface StaffAccessChange {
  tableId: string;
  access?: StaffAccess;
  fields?: Record<string, boolean>;
}

/** Applies several tables' changes as one setup change ("enter once, apply to many"). */
export async function saveStaffAccess(businessId: string, changes: StaffAccessChange[]): Promise<void> {
  const { supabase } = await requireRole(businessId, ["owner", "admin"], "Only the owner or an admin can change what staff see.");
  if (!Array.isArray(changes) || !changes.length || changes.length > 200) throw new Error("Nothing to save.");
  const bp = await getCurrentBlueprint(supabase, businessId);
  const ops: Operation[] = [];
  for (const c of changes) {
    const table = bp.tables.find((t) => t.id === c?.tableId);
    if (!table) throw new Error("That part of the business isn’t there anymore. Reload the page.");
    if (c.access !== undefined && !STAFF_ACCESS.includes(c.access)) throw new Error("Pick what staff can do.");
    const fields = c.fields && typeof c.fields === "object" ? Object.fromEntries(Object.entries(c.fields).filter(([id]) => table.fields.some((f) => f.id === id && f.id !== table.primaryField)).map(([id, v]) => [id, v === true])) : undefined;
    if (!c.access && !(fields && Object.keys(fields).length)) continue;
    ops.push({ op: "setStaffAccess", tableId: table.id, ...(c.access ? { access: c.access } : {}), ...(fields && Object.keys(fields).length ? { fields } : {}) });
  }
  if (!ops.length) return;
  await commitChangeSet(supabase, businessId, { baseVersion: bp.version, source: "ui", summary: "What staff can see", ops });
}
