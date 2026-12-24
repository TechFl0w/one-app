import { NextResponse, type NextRequest } from "next/server";
import { linkNames, zapierCaller, zapierError } from "@/server/zapier";
import { getRecord, updateRecord } from "@/server/records";
import { resolveTable, zapierInput, zapierRecord, ZapierInputError } from "@/integrations/zapier";
import type { Table } from "@/schema/blueprint";

type Ctx = RouteContext<"/api/zapier/records/[recordId]">;

/** One record. ?table=<id or @alias> */
export async function GET(request: NextRequest, ctx: Ctx) {
  let table: Table | undefined;
  try {
    const c = await zapierCaller(request);
    const { recordId } = await ctx.params;
    table = resolveTable(c.bp, request.nextUrl.searchParams.get("table"));
    const record = await getRecord(c.db, c.businessId, table.id, recordId);
    return NextResponse.json(zapierRecord(table, record, { names: await linkNames(c, table, [record]) }));
  } catch (e) {
    return zapierError(e, table);
  }
}

/** Change the given fields; empty ones are left as they are. Prices and amounts aren't changed from Zapier. */
export async function PATCH(request: NextRequest, ctx: Ctx) {
  let table: Table | undefined;
  try {
    const c = await zapierCaller(request);
    const { recordId } = await ctx.params;
    table = resolveTable(c.bp, request.nextUrl.searchParams.get("table"));
    const body = await request.json().catch(() => {
      throw new ZapierInputError("Send the fields as a JSON object.");
    });
    const input = zapierInput(table, body);
    if (!Object.keys(input).length) throw new ZapierInputError("Fill in at least one field to change.");
    const record = await updateRecord(c.db, c.businessId, table.id, recordId, input);
    return NextResponse.json(zapierRecord(table, record, { names: await linkNames(c, table, [record]) }));
  } catch (e) {
    return zapierError(e, table);
  }
}
