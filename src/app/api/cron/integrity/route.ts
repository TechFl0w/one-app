import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isCronRequest } from "@/lib/cronAuth";
import { log } from "@/lib/log";
import { stampHeartbeat } from "@/server/health";
import { startMissingTrials } from "@/server/billing";
import { assessChanged, integrityTick } from "@/server/integrity";

export const maxDuration = 60;

/** Nightly integrity check of every business, called by Vercel Cron (Authorization: Bearer $CRON_SECRET). */
export async function GET(request: NextRequest) {
  if (!isCronRequest(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const started = Date.now();
    const admin = createAdminClient();
    const trialsStarted = await startMissingTrials(admin);
    const tick = await integrityTick(admin, { budgetMs: 40_000 });
    // Then the plain-words assessment of businesses whose findings changed, in the time that's left.
    const assessed = await assessChanged(admin, { deadline: started + 50_000 }).catch((e) => {
      log.error("cron.integrity.assess_failed", {}, e);
      return { assessed: 0, assessFailed: [] as string[] };
    });
    const result = { ...tick, ...assessed, trialsStarted };
    await stampHeartbeat(admin, "integrity", result as Record<string, unknown>);
    return NextResponse.json(result);
  } catch (e) {
    log.error("cron.integrity.failed", {}, e);
    return NextResponse.json({ error: "integrity check failed" }, { status: 500 });
  }
}
