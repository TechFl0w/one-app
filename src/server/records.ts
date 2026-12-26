import "server-only";
import { tenantDb } from "@/lib/supabase/tenant";
import { assertWritable } from "./billing";
import { after } from "next/server";
import { assignNumber } from "@/engine/documents";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Blueprint, Table } from "@/schema/blueprint";
import { RecordId, type RecordQuery, type RecordRow } from "@/schema/records";
import {
  buildRecordQuery,
  linkedIds,
  projectData,
  RecordError,
  assertFilesInBusiness,
  tableOrThrow,
  validateRecordInput,
  recordSaveError,
} from "@/engine/records";
import { getCurrentBlueprint } from "./blueprints";
import { addComputed, loadAllVia, queryWithComputed } from "@/engine/computed";
import { supabaseStore } from "./store";
import { recordUpdateIsRisky } from "@/engine/risk";
import { fillInput } from "@/engine/fill";
import { fillBooking } from "@/engine/bookingFill";
import { contactSource } from "@/integrations/mailchimp";

/**
 * Records CRUD that respects the blueprint. Every call takes a Supabase client acting as the
 * signed-in user, so RLS limits it to that user's businesses. These are the functions the
 * owner agent's tools will call.
 */

type Row = { id: string; table_id?: string; data: Record<string, unknown>; created_at: string; updated_at: string };

const toView = (bp: Blueprint, tableId: string, r: Row): RecordRow => ({
  id: r.id,
  tableId,
  data: projectData(tableOrThrow(bp, tableId), r.data ?? {}),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

function checkId(id: string) {
  if (!RecordId.safeParse(id).success) throw new RecordError("not_found", "Record not found");
}

/** A linked record's stored values (for fields filled from links). */
const loader = (supabase: SupabaseClient, businessId: string) => async (tableId: string, id: string) => {
  if (!RecordId.safeParse(id).success) return null;
  const { data } = await supabase.from("records").select("data").eq("business_id", businessId).eq("table_id", tableId).eq("id", id).maybeSingle();
  return (data?.data as Record<string, unknown>) ?? null;
};

/** Ids of up to two records in a table: enough to tell "just one" from "several". */
const firstIds = (supabase: SupabaseClient, businessId: string, tableId: string) => async () => {
  const { data } = await supabase.from("records").select("id").eq("business_id", businessId).eq("table_id", tableId).limit(2);
  return (data ?? []).map((r) => r.id as string);
};

/** Link fills, then a typed-in booking's end, amount and who (see fillBooking). */
async function fillAll(supabase: SupabaseClient, businessId: string, bp: Blueprint, table: Table, input: unknown, before: Record<string, unknown> | null): Promise<unknown> {
  const load = loader(supabase, businessId);
  const filled = await fillInput(table, input, load);
  if (!bp.scheduling || table.id !== bp.scheduling.bookings.table || !filled || typeof filled !== "object" || Array.isArray(filled)) return filled;
  return fillBooking(bp, table.id, filled as Record<string, unknown>, load, { before, practitioners: firstIds(supabase, businessId, bp.scheduling.practitioners.table) });
}

export async function listRecords(
  supabase: SupabaseClient,
  businessId: string,
  query: RecordQuery,
  blueprint?: Blueprint,
): Promise<{ records: RecordRow[]; total: number }> {
  const bp = blueprint ?? (await getCurrentBlueprint(supabase, businessId));
  // Filters/sorts on computed fields (derived statuses, rollups) run after computing.
  return queryWithComputed(bp, query, async (q) => {
    const params = buildRecordQuery(bp, q);
    const { data, error } = await supabase.rpc("query_records", { p_business_id: businessId, ...params });
    if (error) throw new Error(`Could not load records: ${error.message}`);
    const rows = (data ?? []) as (Row & { total: number })[];
    return { records: rows.map((r) => toView(bp, params.p_table_id, r)), total: rows.length ? Number(rows[0].total) : 0 };
  }, loadAllVia(supabaseStore(supabase, businessId), bp));
}

export async function getRecord(
  supabase: SupabaseClient,
  businessId: string,
  tableId: string,
  recordId: string,
  blueprint?: Blueprint,
): Promise<RecordRow> {
  checkId(recordId);
  const bp = blueprint ?? (await getCurrentBlueprint(supabase, businessId));
  tableOrThrow(bp, tableId);
  const { data, error } = await supabase
    .from("records")
    .select("id, data, created_at, updated_at")
    .eq("business_id", businessId)
    .eq("table_id", tableId)
    .eq("id", recordId)
    .maybeSingle();
  if (error) throw new Error(`Could not load record: ${error.message}`);
  if (!data) throw new RecordError("not_found", "Record not found");
  const [one] = await addComputed(bp, tableId, [toView(bp, tableId, data as Row)], loadAllVia(supabaseStore(supabase, businessId), bp));
  return one;
}

export async function createRecord(
  supabase: SupabaseClient,
  businessId: string,
  tableId: string,
  input: unknown,
): Promise<RecordRow> {
  await assertWritable(businessId);
  const bp = await getCurrentBlueprint(supabase, businessId);
  const table = tableOrThrow(bp, tableId);
  // Quotes and invoices get the next number when they're created without one.
  const data = await assignNumber(bp, tableId, validateRecordInput(table, await fillAll(supabase, businessId, bp, table, input, null), "create"), async (docId) => {
    const { data: n, error } = await supabase.rpc("next_document_number", { p_business_id: businessId, p_document_id: docId });
    if (error) throw new Error(`Could not number the document: ${error.message}`);
    return Number(n);
  }, undefined, async (field, value) => {
    const { data: hit, error } = await supabase.from("records").select("id").eq("business_id", businessId).eq("table_id", tableId).filter(`data->>${field}`, "eq", value).limit(1);
    if (error) throw new Error(`Could not number the document: ${error.message}`);
    return (hit ?? []).length > 0;
  });
  assertFilesInBusiness(table, data, businessId);
  await assertLinksExist(supabase, businessId, linkedIds(table, data));
  const { data: row, error } = await supabase
    .from("records")
    .insert({ business_id: businessId, table_id: tableId, data })
    .select("id, data, created_at, updated_at")
    .single();
  if (error) throw recordSaveError(table, error);
  // With computed values, so callers (screens, the assistant) see the status the record now has.
  const [view] = await addComputed(bp, tableId, [toView(bp, tableId, row as Row)], loadAllVia(supabaseStore(supabase, businessId), bp));
  calendarAfterWrite(bp, businessId, tableId, view.id, (row as Row).data, null);
  return view;
}

/**
 * Right after a save (after the response, so saving stays fast): a booking goes to the connected
 * Google calendars, a client to the Mailchimp audience. The 5-minute background job does the
 * same as a backup. Neither can fail the save; their errors show in Settings › Integrations.
 */
function calendarAfterWrite(bp: Blueprint, businessId: string, tableId: string, recordId: string, data: Record<string, unknown> | null, before: Record<string, unknown> | null) {
  const booking = !!bp.scheduling && tableId === bp.scheduling.bookings.table;
  const client = !!data && contactSource(bp)?.table === tableId;
  if (!booking && !client) return;
  try {
    after(async () => {
            if (booking) {
        const { syncBooking } = await import("./googleCalendar");
        await syncBooking(tenantDb(businessId), bp, businessId, recordId, data, before).catch((e) => console.error("calendar sync", e));
      }
      if (client) {
        const { syncContact } = await import("./mailchimp");
        await syncContact(tenantDb(businessId), bp, businessId, tableId, data, before).catch((e) => console.error("mailchimp sync", e));
      }
    });
  } catch {
    // Outside a request (background jobs): the job's own pass covers it.
  }
}

/** Merges the given fields into the record; `null` clears a field. */
export async function updateRecord(
  supabase: SupabaseClient,
  businessId: string,
  tableId: string,
  recordId: string,
  input: unknown,
  opts: { confirmed?: boolean } = {},
): Promise<RecordRow> {
  checkId(recordId);
  await assertWritable(businessId);
  const bp = await getCurrentBlueprint(supabase, businessId);
  const table = tableOrThrow(bp, tableId);
  const before = bp.scheduling?.bookings.table === tableId ? ((await loader(supabase, businessId)(tableId, recordId)) ?? {}) : null;
  const patch = validateRecordInput(table, await fillAll(supabase, businessId, bp, table, input, before), "update");
  // Only a money field whose amount actually changes needs the owner's OK.
  const current = !opts.confirmed && recordUpdateIsRisky(table, patch) ? (before ?? (await loader(supabase, businessId)(tableId, recordId))) : null;
  if (!opts.confirmed && recordUpdateIsRisky(table, patch, current)) {
    throw new RecordError("needs_confirmation", "Changing a price or amount needs confirmation");
  }
  assertFilesInBusiness(table, patch, businessId);
  await assertLinksExist(supabase, businessId, linkedIds(table, patch));
  const set = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== null));
  const unset = Object.keys(patch).filter((k) => patch[k] === null);
  const { data: rows, error } = await supabase.rpc("patch_record", {
    p_business_id: businessId,
    p_table_id: tableId,
    p_record_id: recordId,
    p_set: set,
    p_unset: unset,
  });
  const row = (rows as Row[] | null)?.[0];
  if (error) throw recordSaveError(table, error);
  if (!row) throw new RecordError("not_found", "Record not found");
  // With computed values, so callers (screens, the assistant) see the status the record now has.
  const [view] = await addComputed(bp, tableId, [toView(bp, tableId, row as Row)], loadAllVia(supabaseStore(supabase, businessId), bp));
  calendarAfterWrite(bp, businessId, tableId, recordId, (row as Row).data, null);
  return view;
}

/** Deleting data is risky (CLAUDE.md rule 5): requires `confirmed`. Owners/admins only (RLS). */
export async function deleteRecord(
  supabase: SupabaseClient,
  businessId: string,
  tableId: string,
  recordId: string,
  opts: { confirmed?: boolean } = {},
): Promise<void> {
  checkId(recordId);
  if (!opts.confirmed) throw new RecordError("needs_confirmation", "Deleting a record needs confirmation");
  await assertWritable(businessId);
  const { data, error } = await supabase
    .from("records")
    .delete()
    .eq("business_id", businessId)
    .eq("table_id", tableId)
    .eq("id", recordId)
    .select("id");
  if (error) throw new Error(`Could not delete record: ${error.message}`);
  if (!data?.length) throw new RecordError("not_found", "Record not found or you are not allowed to delete it");
  const bp = await getCurrentBlueprint(supabase, businessId).catch(() => null);
  if (bp) calendarAfterWrite(bp, businessId, tableId, recordId, null, null);
}

async function assertLinksExist(supabase: SupabaseClient, businessId: string, byTable: Map<string, Set<string>>) {
  for (const [tableId, ids] of byTable) {
    const { data, error } = await supabase
      .from("records")
      .select("id")
      .eq("business_id", businessId)
      .eq("table_id", tableId)
      .in("id", [...ids]);
    if (error) throw new Error(`Could not check linked records: ${error.message}`);
    const found = new Set((data ?? []).map((r) => r.id as string));
    const missing = [...ids].filter((id) => !found.has(id));
    if (missing.length) {
      throw new RecordError("invalid", `Linked record not found: ${missing.join(", ")}`, [
        { field: tableId, message: "Linked record not found" },
      ]);
    }
  }
}
