import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isCronRequest } from "@/lib/cronAuth";
import { log } from "@/lib/log";
import { stampHeartbeat } from "@/server/health";
import { checkAi } from "@/server/aiCheck";
import { alertPlatformAdmins } from "@/server/platformAlerts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Hourly AI check, called by Vercel Cron (Authorization: Bearer $CRON_SECRET). Emails the admins on failure. */
export async function GET(request: NextRequest) {
  if (!isCronRequest(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const result = await checkAi();
  if (!result.ok) {
    log.error("cron.ai_check.failed", { model: result.model, status: result.problem?.provider?.status ?? null, type: result.problem?.provider?.type ?? null });
    await alertPlatformAdmins(result.problem, "hourly AI check");
  }
  try {
    await stampHeartbeat(createAdminClient(), "ai_check", { ok: result.ok, model: result.model, ms: result.ms, kind: result.problem?.kind ?? null });
  } catch (e) {
    log.error("cron.ai_check.heartbeat_failed", {}, e);
  }
  return NextResponse.json({ ok: result.ok, model: result.model, ms: result.ms, kind: result.problem?.kind ?? null }, { status: result.ok ? 200 : 503 });
}
