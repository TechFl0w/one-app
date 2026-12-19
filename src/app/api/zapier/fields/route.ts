import { NextResponse, type NextRequest } from "next/server";
import { zapierCaller, zapierError } from "@/server/zapier";
import { inputFields, outputFields, resolveTable, statusFields } from "@/integrations/zapier";

/**
 * A table's fields as Zapier describes them.
 * ?table=<id or @alias>&mode=create|update|output|status (status: status fields and their options).
 */
export async function GET(request: NextRequest) {
  try {
    const c = await zapierCaller(request);
    const sp = request.nextUrl.searchParams;
    const table = resolveTable(c.bp, sp.get("table"));
    const mode = sp.get("mode") ?? "output";
    if (mode === "status") return NextResponse.json(statusFields(table));
    if (mode === "create" || mode === "update") return NextResponse.json(inputFields(table, c.bp.tables, { forUpdate: mode === "update" }));
    return NextResponse.json(outputFields(table));
  } catch (e) {
    return zapierError(e);
  }
}
