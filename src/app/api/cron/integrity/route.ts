import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isCronRequest } from "@/lib/cronAuth";
import { log } from "@/lib/log";
import { stampHeartbeat } from "@/server/health";
import { integrityTick } from "@/server/integrity";

export const maxDuration = 60;

/** Nightly integrity check of every business, called by Vercel Cron (Authorization: Bearer $CRON_SECRET). */
export async function GET(request: NextRequest) {
  if (!isCronRequest(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const admin = createAdminClient();
    const result = await integrityTick(admin);
    await stampHeartbeat(admin, "integrity", result as Record<string, unknown>);
    return NextResponse.json(result);
  } catch (e) {
    log.error("cron.integrity.failed", {}, e);
    return NextResponse.json({ error: "integrity check failed" }, { status: 500 });
  }
}
