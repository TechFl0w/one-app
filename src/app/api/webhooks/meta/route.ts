import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { eventRows, subscriptionProblem, verifySignature, verifySubscription } from "@/integrations/metaWebhook";

/**
 * Meta webhooks for Instagram, Messenger and Facebook Pages (Tailor Waves Meta app).
 * Meta app › use case › Configure webhooks: callback URL <app>/api/webhooks/meta, verify token =
 * META_WEBHOOK_VERIFY_TOKEN. Events are signed with the app secret (META_APP_SECRET).
 */

/** Meta's "Verify and save": echo hub.challenge when the verify token matches. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const challenge = verifySubscription(params, process.env.META_WEBHOOK_VERIFY_TOKEN);
  if (challenge === null) {
    const why = subscriptionProblem(params, process.env.META_WEBHOOK_VERIFY_TOKEN) ?? "refused";
    return new NextResponse(`Forbidden: ${why}`, { status: 403, headers: { "content-type": "text/plain", "cache-control": "no-store" } });
  }
  return new NextResponse(challenge, { headers: { "content-type": "text/plain", "cache-control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const secret = process.env.META_APP_SECRET;
  if (!secret) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const raw = await request.text();
  if (!verifySignature(raw, request.headers.get("x-hub-signature-256"), secret)) {
    return NextResponse.json({ error: "invalid signature" }, { status: 403 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "bad body" }, { status: 400 });
  }
  const rows = eventRows(body);
  if (rows.length) {
    const { error } = await createAdminClient("public").from("meta_webhook_events").insert(rows);
    if (error) {
      console.error("meta webhook store failed", error);
      // 500 makes Meta retry.
      return NextResponse.json({ error: "failed" }, { status: 500 });
    }
  }
  return NextResponse.json({ ok: true, stored: rows.length });
}
