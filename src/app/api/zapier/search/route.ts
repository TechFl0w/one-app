import { NextResponse, type NextRequest } from "next/server";
import { linkNames, zapierCaller, zapierError } from "@/server/zapier";
import { listRecords } from "@/server/records";
import { resolveTable, zapierInput, zapierRecord, ZapierInputError } from "@/integrations/zapier";
import type { Table } from "@/schema/blueprint";

/**
 * Find records: ?table=<id or @alias>&field=<id or label>&value=… (an exact match; choices by
 * label, emails ignoring case). Newest first; Zapier uses the first.
 */
export async function GET(request: NextRequest) {
  let table: Table | undefined;
  try {
    const c = await zapierCaller(request);
    const sp = request.nextUrl.searchParams;
    table = resolveTable(c.bp, sp.get("table"));
    const key = sp.get("field") ?? "";
    const value = (sp.get("value") ?? "").trim();
    if (!key || !value) throw new ZapierInputError("Pick a field and the value to look for.");
    const parsed = zapierInput(table, { [key]: value });
    const [fieldId, v] = Object.entries(parsed)[0] ?? [];
    if (!fieldId) throw new ZapierInputError("Pick a field and the value to look for.");
    const field = table.fields.find((f) => f.id === fieldId)!;
    const exact = typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? v : String(v);
    // Emails are stored as typed: look case-insensitively, then keep exact matches.
    const { records } = await listRecords(c.db, c.businessId, {
      table: table.id,
      filters: [{ field: fieldId, op: field.type === "email" ? "contains" : "eq", value: exact }],
      sort: [{ field: "_created_at", dir: "desc" }],
      limit: 10,
    });
    const hits = field.type === "email" ? records.filter((r) => String(r.data[fieldId] ?? "").trim().toLowerCase() === String(exact).toLowerCase()) : records;
    const names = await linkNames(c, table, hits);
    return NextResponse.json(hits.map((r) => zapierRecord(table!, r, { names })));
  } catch (e) {
    return zapierError(e, table);
  }
}
