import { NextResponse } from "next/server";
import { zapierCaller, zapierError } from "@/server/zapier";

/** Zapier's connection test: names the business, so the account reads "Tailor Waves (Denman Chiro)". */
export async function GET(request: Request) {
  try {
    const c = await zapierCaller(request);
    return NextResponse.json({ business_id: c.businessId, business: c.bp.business.name });
  } catch (e) {
    return zapierError(e);
  }
}
