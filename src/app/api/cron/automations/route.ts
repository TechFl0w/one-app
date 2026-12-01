import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { automationTick } from "@/server/automations";
import { socialTick } from "@/server/social";

/** Automation worker, called by Vercel Cron (Authorization: Bearer $CRON_SECRET). */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const db = createAdminClient();
    const result = await automationTick(db);
    // Scheduled social posts, videos still processing, and daily stats.
    const social = await socialTick(db).catch((e) => (console.error("social tick", e), null));
    return NextResponse.json({ ...result, social });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "tick failed" }, { status: 500 });
  }
}
