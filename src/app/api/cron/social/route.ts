import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isCronRequest } from "@/lib/cronAuth";
import { log } from "@/lib/log";
import { stampHeartbeat } from "@/server/health";
import { youtubeTick } from "@/server/youtube";
import { instagramTick } from "@/server/instagram";
import { facebookTick } from "@/server/facebookPage";

/** Video uploads take a while: this job has its own few minutes, apart from automations. */
export const maxDuration = 300;

/** Social accounts: YouTube (uploads, comments, stats) Instagram (post and story stats) and Facebook Pages (post stats). Vercel Cron, every 5 minutes. */
export async function GET(request: NextRequest) {
  if (!isCronRequest(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const admin = createAdminClient();
    const youtube = await youtubeTick(admin, Date.now() + 200_000);
    const instagram = await instagramTick(admin, Date.now() + 40_000).catch((e) => {
      log.error("cron.social.instagram", {}, e);
      return { accounts: 0, errors: 1 };
    });
    const facebook = await facebookTick(admin, Date.now() + 30_000).catch((e) => {
      log.error("cron.social.facebook", {}, e);
      return { pages: 0, errors: 1 };
    });
    const result = { ...youtube, instagram, facebook };
    await stampHeartbeat(admin, "social", result as Record<string, unknown>);
    return NextResponse.json(result);
  } catch (e) {
    log.error("cron.social.failed", {}, e);
    return NextResponse.json({ error: "tick failed" }, { status: 500 });
  }
}
