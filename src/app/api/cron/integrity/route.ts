import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { integrityTick } from "@/server/integrity";

export const maxDuration = 60;

/** Nightly integrity check of every business, called by Vercel Cron (Authorization: Bearer $CRON_SECRET). */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const digest = (v: string) => createHash("sha256").update(v).digest();
  if (!secret || !timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await integrityTick(createAdminClient()));
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "integrity check failed" }, { status: 500 });
  }
}
