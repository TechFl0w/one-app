import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Which build is live now. An open tab compares it with the build it loaded (NewVersionNotice). */
export function GET() {
  return NextResponse.json({ build: process.env.VERCEL_GIT_COMMIT_SHA ?? "" }, { headers: { "cache-control": "no-store" } });
}
