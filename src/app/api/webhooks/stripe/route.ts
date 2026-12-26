import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripeClient } from "@/server/payments";
import { handleStripeEvent } from "@/server/stripeWebhook";
import { log } from "@/lib/log";
import { verifyStripeEvent, webhookSecrets } from "@/server/stripeSignature";

/**
 * Stripe webhooks (a Connect endpoint, so events from connected accounts arrive here too).
 * Verified with STRIPE_WEBHOOK_SECRET; events already handled are skipped (stripe_events). A second
 * endpoint for Tailor Waves' own account (plans, AI credit) points here too, with its own secret in
 * STRIPE_PLATFORM_WEBHOOK_SECRET. See src/server/stripeWebhook.ts.
 */
export async function POST(request: NextRequest) {
  const secrets = webhookSecrets();
  if (!secrets.length || !process.env.STRIPE_SECRET_KEY) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const raw = await request.text();
  const signature = request.headers.get("stripe-signature") ?? "";
  const verified = verifyStripeEvent(stripeClient(), raw, signature, secrets);
  if ("problem" in verified) {
    // The reason shows in Stripe's delivery log, so a wrong or mis-pasted secret is easy to spot.
    log.warn("stripe.webhook_rejected", { problem: verified.problem, detail: verified.detail, secrets: secrets.length });
    return NextResponse.json({ error: "invalid signature", reason: verified.problem }, { status: 400 });
  }
  const { event } = verified;
  try {
    const { status, result } = await handleStripeEvent(createAdminClient("public"), event);
    return NextResponse.json(status === 200 ? { ok: true, result } : { error: result }, { status });
  } catch (e) {
    log.error("stripe.webhook_failed", { eventId: event.id, type: event.type }, e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
