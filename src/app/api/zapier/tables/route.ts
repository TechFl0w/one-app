import { NextResponse } from "next/server";
import { zapierCaller, zapierError } from "@/server/zapier";
import { zapierTables } from "@/integrations/zapier";

/** The business's tables, for Zapier's "Table" dropdown. */
export async function GET(request: Request) {
  try {
    const c = await zapierCaller(request);
    return NextResponse.json(zapierTables(c.bp));
  } catch (e) {
    return zapierError(e);
  }
}
