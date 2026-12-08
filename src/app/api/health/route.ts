import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isCronRequest } from "@/lib/cronAuth";
import { healthReport } from "@/server/health";

export const dynamic = "force-dynamic";

/**
 * Uptime check. Anyone gets ok/503; the details (schema version, cron lag) only with
 * `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: NextRequest) {
  let report;
  try {
    report = await healthReport(createAdminClient());
  } catch (e) {
    console.error(e);
    return NextResponse.json({ ok: false }, { status: 503, headers: { "cache-control": "no-store" } });
  }
  const body = isCronRequest(request.headers.get("authorization")) ? report : { ok: report.ok };
  return NextResponse.json(body, { status: report.ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
