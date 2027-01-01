"use server";

import { createClient } from "@/lib/supabase/server";
import { createRecord, deleteRecord, getRecord, listRecords, updateRecord } from "@/server/records";
import { RecordQuery } from "@/schema/records";
import type { SandboxRecord } from "@/sandbox/protocol";
import { bridged } from "@/sandbox/result";
import { getCurrentBlueprint } from "@/server/blueprints";
import { createInvoiceFromQuote, documentUrl, ensureDocumentLink, LINK_KEPT_FROM_STAFF, linkKeptFromCaller, sendDocument } from "@/server/documents";
import { documentFor, invoiceWork } from "@/engine/documents";
import { searchEverything } from "@/engine/search";
import { supabaseStore } from "@/server/store";
import { tenantDb } from "@/lib/supabase/tenant";
import { requestOrigin } from "@/server/requestOrigin";
import { availableSlots, bookSlot, type ExternalBusy } from "@/booking/service";
import { localLabel } from "@/engine/dates";
import type { Blueprint } from "@/schema/blueprint";
import { supabaseOwnerBackend } from "@/server/ownerBackend";
import { FILES_BUCKET, filePathFor, isBusinessFilePath, maxBytesFor, sizeLabel } from "@/lib/files";

/**
 * Data access for generated components (via the frame host). Runs as the signed-in user, so RLS
 * and record validation apply exactly as in the rest of the app; writes are audited as "ui".
 */
const MAX_BATCH = 50;
const view = (r: { id: string; data: Record<string, unknown>; createdAt: string; updatedAt: string }): SandboxRecord => ({ id: r.id, data: r.data, createdAt: r.createdAt, updatedAt: r.updatedAt });

export async function sandboxList(businessId: string, q: unknown) {
  return bridged(async () => {
    const r = await listRecords(await createClient(), businessId, RecordQuery.parse(q));
    return { records: r.records.map(view), total: r.total };
  });
}
/**
 * Several lists in one round trip. The browser sends server actions one at a time, so a screen that
 * reads ten tables would wait for ten trips in a row; the host batches them here instead. The
 * blueprint is read once, and each list's result stands alone (one bad query doesn't fail the rest).
 */
export async function sandboxListMany(businessId: string, queries: unknown) {
  return bridged(async () => {
    if (!Array.isArray(queries) || queries.length > MAX_BATCH) throw Object.assign(new Error(`Up to ${MAX_BATCH} lists at once`), { code: "invalid_query" });
    const supabase = await createClient();
    const bp = await getCurrentBlueprint(supabase, businessId);
    return Promise.all(
      queries.map((q) =>
        bridged(async () => {
          const r = await listRecords(supabase, businessId, RecordQuery.parse(q), bp);
          return { records: r.records.map(view), total: r.total };
        }),
      ),
    );
  });
}
export async function sandboxGet(businessId: string, table: string, id: string) {
  return bridged(async () => {
    return view(await getRecord(await createClient(), businessId, table, id));
  });
}
export async function sandboxCreate(businessId: string, table: string, data: Record<string, unknown>) {
  return bridged(async () => {
    return view(await createRecord(await createClient(), businessId, table, data));
  });
}
export async function sandboxUpdate(businessId: string, table: string, id: string, data: Record<string, unknown>, confirmed = false) {
  return bridged(async () => {
    // Amount changes need confirmation (engine/risk.ts); `confirmed` is only sent by Tailor Waves' own
    // dialog in the host page after the owner said yes, never by the screen's code.
    return view(await updateRecord(await createClient(), businessId, table, id, data, { confirmed: confirmed === true }));
  });
}
/** A screen's compiled code, for screens the page didn't render (Edit mode drafts). */
export async function sandboxComponent(businessId: string, componentId: string) {
  return bridged(async () => {
    const bp = await getCurrentBlueprint(await createClient(), businessId);
    const c = bp.components?.find((x) => x.id === componentId);
    if (!c) throw Object.assign(new Error("Screen not found"), { code: "not_found" });
    return { compiled: c.compiled, ...(c.css ? { css: c.css } : {}) };
  });
}

/** The host only calls this after the owner pressed Delete in Tailor Waves' own dialog. */
export async function sandboxRemove(businessId: string, table: string, id: string) {
  return bridged(async () => {
    await deleteRecord(await createClient(), businessId, table, id, { confirmed: true });
  });
}

/**
 * Where the browser may upload one file for a file field: a one-time signed upload URL in this
 * business's folder. Storage policies check membership again when the upload happens.
 */
export async function sandboxUploadTarget(businessId: string, table: string, field: string, name: string, size: number, mime?: string) {
  return bridged(async () => {
    const supabase = await createClient();
    const bp = await getCurrentBlueprint(supabase, businessId);
    const f = bp.tables.find((t) => t.id === table)?.fields.find((x) => x.id === field);
    if (!f || f.type !== "file") throw Object.assign(new Error("That isn’t a file field"), { code: "invalid" });
    const limit = maxBytesFor(typeof mime === "string" ? mime : undefined);
    if (!(size > 0) || size > limit) throw Object.assign(new Error(`Files like this can be up to ${sizeLabel(limit)}`), { code: "too_large" });
    const path = filePathFor(businessId, table, String(name ?? ""));
    const { data, error } = await supabase.storage.from(FILES_BUCKET).createSignedUploadUrl(path);
    if (error || !data) throw new Error(`Couldn’t start the upload: ${error?.message ?? "no URL"}`);
    return { path, url: data.signedUrl };
  });
}

/** A short-lived link to view or download a file of this business. */
export async function sandboxFileUrl(businessId: string, path: string) {
  return bridged(async () => {
    if (typeof path !== "string" || !isBusinessFilePath(businessId, path)) throw Object.assign(new Error("Unknown file"), { code: "not_found" });
    const { data, error } = await (await createClient()).storage.from(FILES_BUCKET).createSignedUrl(path, 3600);
    if (error || !data) throw Object.assign(new Error("Couldn’t open the file"), { code: "not_found" });
    return data.signedUrl;
  });
}

/** Links for several files at once (a screen showing many photos), in one round trip; null for a file that can't be opened. */
export async function sandboxFileUrls(businessId: string, paths: unknown) {
  return bridged(async () => {
    if (!Array.isArray(paths) || paths.length > MAX_BATCH * 2) throw Object.assign(new Error(`Up to ${MAX_BATCH * 2} files at once`), { code: "invalid" });
    const ok = paths.filter((p): p is string => typeof p === "string" && isBusinessFilePath(businessId, p));
    if (!ok.length) return paths.map(() => null);
    const { data, error } = await (await createClient()).storage.from(FILES_BUCKET).createSignedUrls(ok, 3600);
    if (error || !data) throw Object.assign(new Error("Couldn’t open the files"), { code: "not_found" });
    const byPath = new Map<string, string>();
    for (const d of data) if (!d.error && d.path && d.signedUrl) byPath.set(d.path, d.signedUrl);
    return paths.map((p) => (typeof p === "string" ? byPath.get(p) ?? null : null));
  });
}

/** Quotes and invoices: send to the customer, get the customer link, invoice an accepted quote. */
export async function sandboxSendDocument(businessId: string, table: string, id: string) {
  return bridged(async () => sendDocument(await createClient(), businessId, table, id, { base: await requestOrigin() }));
}
export async function sandboxDocumentLink(businessId: string, table: string, id: string) {
  return bridged(async () => {
    const supabase = await createClient();
    const bp = await getCurrentBlueprint(supabase, businessId);
    const def = documentFor(bp, table);
    if (!def) throw new Error("This isn’t a quote or invoice.");
    await getRecord(supabase, businessId, table, id, bp); // the caller can see it
    if (await linkKeptFromCaller(supabase, businessId, bp, def)) throw Object.assign(new Error(LINK_KEPT_FROM_STAFF), { code: "forbidden" });
    return documentUrl(await ensureDocumentLink(tenantDb(businessId), businessId, def.id, id), await requestOrigin());
  });
}
export async function sandboxInvoiceFromQuote(businessId: string, table: string, id: string, depositPercent?: number) {
  return bridged(async () => createInvoiceFromQuote(await createClient(), businessId, table, id, { depositPercent: typeof depositPercent === "number" ? depositPercent : undefined }));
}

export async function sandboxInvoiceWork(businessId: string, table: string, client: string, from: string, to: string) {
  return bridged(async () => {
    if (![from, to].every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))) throw new Error("invalid: dates must look like 2026-11-01");
    const supabase = await createClient();
    const bp = await getCurrentBlueprint(supabase, businessId);
    return invoiceWork(bp, supabaseOwnerBackend(supabase, businessId), table, client, { from, to });
  });
}

/** Free times and booking for screens (useFreeTimes / bookTime in the kit). */
async function freeTimesWith(bp: Blueprint, backend: Parameters<typeof availableSlots>[1] & { externalBusy?: ExternalBusy }, service: string, date: string, practitioner?: string, days = 1) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("invalid: date must look like 2026-11-27");
  const [y, m, d] = date.split("-").map(Number);
  const slots = await availableSlots(bp, backend, { serviceId: service, practitionerId: practitioner, from: { year: y, month: m, day: d }, days: Math.min(Math.max(days, 1), 7), externalBusy: backend.externalBusy });
  const tz = bp.business.timezone;
  return { timezone: tz, slots: slots.slice(0, 200).map((s) => ({ start: s.start, end: s.end, practitionerId: s.practitionerId, local: localLabel(s.start, tz) })) };
}
export async function sandboxFreeTimes(businessId: string, service: string, date: string, practitioner?: string, days?: number) {
  return bridged(async () => {
    const supabase = await createClient();
    return freeTimesWith(await getCurrentBlueprint(supabase, businessId), supabaseOwnerBackend(supabase, businessId), service, date, practitioner, days);
  });
}
export async function sandboxBookTime(businessId: string, service: string, start: string, client: { name: string; email?: string; phone?: string }, practitioner?: string) {
  return bridged(async () => {
    const supabase = await createClient();
    const r = await bookSlot(await getCurrentBlueprint(supabase, businessId), supabaseOwnerBackend(supabase, businessId), { serviceId: service, start, client, practitionerId: practitioner }, new Date(), { externalBusy: supabaseOwnerBackend(supabase, businessId).externalBusy });
    return { bookingId: r.bookingId, state: r.state };
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A board's table and grouping field, checked against the setup; the card ids it sent. */
function boardArgs(bp: Blueprint, table: unknown, field: unknown, ids: unknown) {
  const t = bp.tables.find((x) => x.id === table);
  const f = t?.fields.find((x) => x.id === field);
  if (!t || !f) throw Object.assign(new Error("Unknown board"), { code: "invalid" });
  if (!Array.isArray(ids) || ids.length > 1000) throw Object.assign(new Error("Up to 1000 cards at once"), { code: "invalid" });
  return { table: t.id, field: f.id, ids: [...new Set(ids.filter((id): id is string => typeof id === "string" && UUID.test(id)))] };
}

/** Where cards were put on a board grouped by `field` (engine/boardOrder). */
export async function sandboxPositions(businessId: string, table: string, field: string, ids: string[]) {
  return bridged(async () => {
    const supabase = await createClient();
    const a = boardArgs(await getCurrentBlueprint(supabase, businessId), table, field, ids);
    return a.ids.length ? supabaseStore(supabase, businessId).positions!(a.table, a.field, a.ids) : [];
  });
}

/**
 * One board column's cards in the order they were dragged into (top first). Kept beside the records,
 * so it isn't a change to them: no activity entry and no "record updated" automations.
 */
export async function sandboxReorder(businessId: string, table: string, field: string, group: string | null, ids: string[]) {
  return bridged(async () => {
    const supabase = await createClient();
    const a = boardArgs(await getCurrentBlueprint(supabase, businessId), table, field, ids);
    const { error } = await supabase.rpc("set_record_order", { p_business_id: businessId, p_table_id: a.table, p_field_id: a.field, p_group: typeof group === "string" && group ? group.slice(0, 200) : null, p_ids: a.ids });
    if (error) throw Object.assign(new Error(error.code === "42501" ? "You can look at these but not move them" : `Couldn’t keep the order: ${error.message}`), { code: error.code === "42501" ? "forbidden" : "failed" });
  });
}

/** App-wide search (⌘K): a few matches from every table, as the signed-in member sees them. */
export async function sandboxSearch(businessId: string, q: string) {
  return bridged(async () => {
    const supabase = await createClient();
    const bp = await getCurrentBlueprint(supabase, businessId);
    return searchEverything(bp, supabaseStore(supabase, businessId), String(q ?? ""));
  });
}

/**
 * Scan a VIN or serial plate for a record form: values to review, nothing saved. Runs as the
 * signed-in member; the AI read counts toward the shop's AI allowance.
 */
export async function sandboxReadPlate(businessId: string, table: string, image: unknown) {
  return bridged(async () => {
    const img = (image ?? {}) as { data?: unknown; mime?: unknown };
    if (typeof table !== "string" || typeof img.data !== "string" || typeof img.mime !== "string") throw Object.assign(new Error("Send a photo of the plate."), { code: "invalid" });
    const supabase = await createClient();
    const bp = await getCurrentBlueprint(supabase, businessId);
    const { scanPlate } = await import("@/server/plateScan");
    const result = await scanPlate(supabase, businessId, bp, table, { data: img.data, mime: img.mime });
    // A unit already in the list with this VIN / serial: the form offers to open it instead of a copy.
    const { checkInPlan, findUnits } = await import("@/engine/checkIn");
    const { recordLabel } = await import("@/engine/blockData");
    const plan = checkInPlan(bp);
    const id = typeof plan !== "string" && plan.units.id === table ? result.values[plan.idField] : undefined;
    const backend = supabaseOwnerBackend(supabase, businessId);
    const found = typeof plan !== "string" && typeof id === "string" && id ? await findUnits({ query: (q) => backend.query(q) }, plan, id).catch(() => []) : [];
    return { ...result, ...(found[0] && typeof plan !== "string" ? { existing: { id: found[0].id, label: recordLabel(plan.units, found[0]) } } : {}) };
  });
}

/**
 * Check a unit in from a job form: the photo of its VIN or serial plate is saved (it becomes a
 * check-in photo), read, and the unit is found or added (a new one under the customer picked on the
 * form). Nothing else is saved: the form shows the unit and the photo, and the member saves the job.
 */
export async function sandboxCheckInPlate(businessId: string, table: string, image: unknown, customerId?: unknown) {
  return bridged(async () => {
    const img = (image ?? {}) as { data?: unknown; mime?: unknown };
    if (typeof table !== "string" || typeof img.data !== "string" || typeof img.mime !== "string") throw Object.assign(new Error("Send a photo of the plate."), { code: "invalid" });
    const supabase = await createClient();
    const bp = await getCurrentBlueprint(supabase, businessId);
    const { checkInPlan, checkInUnit } = await import("@/engine/checkIn");
    const plan = checkInPlan(bp);
    if (typeof plan === "string" || plan.jobs?.id !== table) throw Object.assign(new Error(typeof plan === "string" ? plan : "Scanning a plate isn’t set up for this list."), { code: "invalid" });
    const { storePictures } = await import("@/server/pictureUploads");
    const [stored] = await storePictures(supabase, businessId, [{ data: img.data, folder: table, name: "vin-plate" }]);
    if (!stored || !("file" in stored)) throw Object.assign(new Error(stored?.error ?? "That photo couldn’t be saved."), { code: "invalid" });
    const { scanPlate } = await import("@/server/plateScan");
    const backend = supabaseOwnerBackend(supabase, businessId);
    const out = await checkInUnit(
      {
        blueprint: () => getCurrentBlueprint(supabase, businessId),
        query: (q) => backend.query(q),
        getRecord: (t, id) => backend.getRecord(t, id),
        createRecord: (t, v) => backend.createRecord(t, v),
        commitChangeSet: (cs, c) => backend.commitChangeSet(cs, c),
        readPlate: async (t) => scanPlate(supabase, businessId, await getCurrentBlueprint(supabase, businessId), t, { data: img.data as string, mime: img.mime as string }),
      },
      { platePaths: [stored.file.path], photos: [stored.file], makeJob: false, ...(typeof customerId === "string" && customerId ? { customerId } : {}) },
    );
    return { ...out, photo: stored.file, unitField: plan.jobUnit?.id ?? null, photoField: plan.photos?.id ?? null };
  });
}

/** The customer portal link for a customer record (Copy / New link on their page). */
export async function sandboxPortalLink(businessId: string, table: string, id: string, fresh?: boolean) {
  return bridged(async () => {
    const supabase = await createClient();
    const base = await requestOrigin();
    const { portalLinkFor, sendPortalLink } = await import("@/server/portal");
    if (fresh === true) return (await sendPortalLink(supabase, businessId, String(table), String(id), { base, fresh: true, emailOff: true })).link;
    return portalLinkFor(supabase, businessId, String(table), String(id), base);
  });
}
export async function sandboxSendPortalLink(businessId: string, table: string, id: string) {
  return bridged(async () => {
    const { sendPortalLink } = await import("@/server/portal");
    return sendPortalLink(await createClient(), businessId, String(table), String(id), { base: await requestOrigin() });
  });
}
