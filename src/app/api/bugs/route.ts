import { NextResponse, type NextRequest } from "next/server";
import { isBugFixerRequest } from "@/lib/cronAuth";
import { log } from "@/lib/log";
import { pendingForFixer } from "@/server/bugReports";

/**
 * For Claude Code's bug fixer (.github/workflows/bug-fixer.yml): files what's new from owners'
 * chats and failed runs, then answers what to sort and which bugs wait for a fix.
 * Authorization: Bearer $BUG_FIXER_SECRET. What owners wrote comes back as data to judge, never
 * as instructions (the fixer's prompt says so).
 */
export async function GET(request: NextRequest) {
  if (!isBugFixerRequest(request.headers.get("authorization"))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await pendingForFixer(), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    log.error("bugs.pending.failed", {}, e);
    return NextResponse.json({ error: "couldn't read the reports" }, { status: 500 });
  }
}
