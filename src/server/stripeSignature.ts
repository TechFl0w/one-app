import type Stripe from "stripe";

/**
 * The webhook signing secrets this server accepts: the Connect endpoint's (STRIPE_WEBHOOK_SECRET)
 * and the endpoint for Tailor Waves' own account (STRIPE_PLATFORM_WEBHOOK_SECRET). Spaces, line
 * breaks and quotes pasted around a value in the hosting settings are dropped, since a whsec_
 * secret never contains them.
 */
export function webhookSecrets(env: Record<string, string | undefined> = process.env): string[] {
  return [env.STRIPE_WEBHOOK_SECRET, env.STRIPE_PLATFORM_WEBHOOK_SECRET]
    .map((s) => (s ?? "").trim().replace(/^["']+|["']+$/g, "").trim())
    .filter((s) => s.length > 0);
}

/** Why a delivery wasn't accepted, in words safe to show in Stripe's delivery log (no secret in it). */
export type SignatureProblem = "no signature header" | "secret is not a whsec_ signing secret" | "signature does not match this server's signing secret" | "signature too old";

export type Verified = { event: Stripe.Event } | { problem: SignatureProblem; detail: string };

/** Checks a delivery against each secret in turn; the first that verifies wins. */
export function verifyStripeEvent(stripe: Pick<Stripe, "webhooks">, raw: string, signature: string, secrets: string[]): Verified {
  if (!signature) return { problem: "no signature header", detail: "missing stripe-signature header" };
  let detail = "";
  for (const secret of secrets) {
    try {
      return { event: stripe.webhooks.constructEvent(raw, signature, secret) };
    } catch (e) {
      // Not signed with this endpoint's secret: try the other one.
      detail ||= e instanceof Error ? e.message : String(e);
    }
  }
  if (!secrets.some((s) => s.startsWith("whsec_"))) return { problem: "secret is not a whsec_ signing secret", detail };
  if (/timestamp outside the tolerance/i.test(detail)) return { problem: "signature too old", detail };
  return { problem: "signature does not match this server's signing secret", detail };
}
