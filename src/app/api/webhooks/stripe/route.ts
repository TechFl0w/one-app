import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { applyStripeEvent, stripeClient } from "@/server/payments";

/**
 * Stripe webhooks (a Connect endpoint, so events from connected accounts arrive here too).
 * Verified with STRIPE_WEBHOOK_SECRET; handling is idempotent, so Stripe's retries are safe.
 * A second endpoint for TailorWaves' own account (AI credit owners buy) may point here too, with its
 * own secret in STRIPE_PLATFORM_WEBHOOK_SECRET.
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
    return NextResponse.json({ ok: true, result: await applyStripeEvent(createAdminClient("public"), event) });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
