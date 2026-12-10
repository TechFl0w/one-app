import { NextResponse, type NextRequest } from "next/server";
import { verifyWebhook } from "@clerk/nextjs/webhooks";
import { removeAccountData } from "@/server/account";
import { log } from "@/lib/log";

/**
 * Clerk webhooks (signed; CLERK_WEBHOOK_SIGNING_SECRET). `user.deleted`: someone's Clerk account is
 * gone (deleted in Clerk's dashboard or by our own Delete account), so their access goes too.
 */
export async function POST(request: NextRequest) {
  if (!process.env.CLERK_WEBHOOK_SIGNING_SECRET) return NextResponse.json({ error: "not configured" }, { status: 503 });
  let evt;
  try {
    evt = await verifyWebhook(request);
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }
  if (evt.type !== "user.deleted" || !evt.data.id) return NextResponse.json({ ok: true, result: "ignored" });
  try {
    const r = await removeAccountData(evt.data.id, { via: "clerk" });
    if (r.ownerless.length) log.warn("account.deleted_with_businesses", { ownerless: r.ownerless });
    return NextResponse.json({ ok: true, result: "removed" });
  } catch (e) {
    log.error("clerk.webhook_failed", { type: evt.type }, e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
