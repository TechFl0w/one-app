import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripeClient } from "@/server/payments";
import { handleStripeEvent } from "@/server/stripeWebhook";
import { log } from "@/lib/log";

/**
 * Stripe webhooks (a Connect endpoint, so events from connected accounts arrive here too).
 * Verified with STRIPE_WEBHOOK_SECRET; events already handled are skipped (stripe_events). A second
 * endpoint for Tailor Waves' own account (plans, AI credit) points here too, with its own secret in
 * STRIPE_PLATFORM_WEBHOOK_SECRET. See src/server/stripeWebhook.ts.
 */
export async function POST(request: NextRequest) {
  const secrets = [process.env.STRIPE_WEBHOOK_SECRET, process.env.STRIPE_PLATFORM_WEBHOOK_SECRET].filter((s): s is string => !!s);
  if (!secrets.length || !process.env.STRIPE_SECRET_KEY) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const raw = await request.text();
  const signature = request.headers.get("stripe-signature") ?? "";
  let event;
  for (const secret of secrets) {
    try {
      event = stripeClient().webhooks.constructEvent(raw, signature, secret);
      break;
    } catch {
      // not signed with this endpoint's secret: try the other one
    }
  }
  if (!event) return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  try {
    const { status, result } = await handleStripeEvent(createAdminClient("public"), event);
    return NextResponse.json(status === 200 ? { ok: true, result } : { error: result }, { status });
  } catch (e) {
    log.error("stripe.webhook_failed", { eventId: event.id, type: event.type }, e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
