import { NextResponse, type NextRequest } from "next/server";
import { linkNames, zapierCaller, zapierError } from "@/server/zapier";
import { createRecord, listRecords } from "@/server/records";
import { resolveTable, statusFields, zapierInput, zapierRecord, ZapierInputError } from "@/integrations/zapier";
import type { Table } from "@/schema/blueprint";

/**
 * Polling triggers, newest first (Zapier keeps the ids it has seen and fires on the rest).
 * ?table=<id or @alias>&event=new|changed|status[&field=<status field>&option=<option id or label>]
 * - new: records as they are created.
 * - changed: each change to a record (created records only once they change).
 * - status: records that reached `option` in `field` (each record once per status).
 */
export async function GET(request: NextRequest) {
  let table: Table | undefined;
  try {
    const c = await zapierCaller(request);
    const sp = request.nextUrl.searchParams;
    table = resolveTable(c.bp, sp.get("table"));
    const event = sp.get("event") ?? "new";
    const limit = Math.min(Math.max(Number(sp.get("limit")) || 50, 1), 100);
    if (event === "status") {
      const field = statusFields(table).find((f) => f.id === sp.get("field"));
      if (!field) throw new ZapierInputError(`Pick a status field of ${table.label}.`);
      const want = sp.get("option") ?? "";
      const option = field.options.find((o) => o.id === want) ?? field.options.find((o) => o.label.toLowerCase() === want.trim().toLowerCase());
      if (!option) throw new ZapierInputError(`Pick one of the ${field.label} choices.`);
      const { records } = await listRecords(c.db, c.businessId, { table: table.id, filters: [{ field: field.id, op: "eq", value: option.id }], sort: [{ field: "_updated_at", dir: "desc" }], limit });
      const names = await linkNames(c, table, records);
      return NextResponse.json(records.map((r) => zapierRecord(table!, r, { names, idMode: { field: field.id } })));
    }
    if (event !== "new" && event !== "changed") throw new ZapierInputError("event must be new, changed or status.");
    const { records } = await listRecords(c.db, c.businessId, { table: table.id, sort: [{ field: event === "new" ? "_created_at" : "_updated_at", dir: "desc" }], limit });
    const rows = event === "changed" ? records.filter((r) => r.updatedAt !== r.createdAt) : records;
    const names = await linkNames(c, table, rows);
    return NextResponse.json(rows.map((r) => zapierRecord(table!, r, { names, idMode: event === "new" ? "record" : "change" })));
  } catch (e) {
    return zapierError(e, table);
  }
}

/** Create a record. ?table=<id or @alias>; body: fields by id or label. */
export async function POST(request: NextRequest) {
  let table: Table | undefined;
  try {
    const c = await zapierCaller(request);
    table = resolveTable(c.bp, request.nextUrl.searchParams.get("table"));
    const body = await request.json().catch(() => {
      throw new ZapierInputError("Send the fields as a JSON object.");
    });
    const record = await createRecord(c.db, c.businessId, table.id, zapierInput(table, body));
    const names = await linkNames(c, table, [record]);
    return NextResponse.json(zapierRecord(table, record, { names }), { status: 201 });
  } catch (e) {
    return zapierError(e, table);
  }
}
