import Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { verifyStripeEvent, webhookSecrets } from "./stripeSignature";

const stripe = new Stripe("sk_test_dummy");
const SECRET = "whsec_testsecret0123456789abcdef";
const payload = JSON.stringify({ id: "evt_1", object: "event", type: "customer.subscription.updated", livemode: false, data: { object: {} } });
const signed = (secret = SECRET, timestamp?: number) => stripe.webhooks.generateTestHeaderString({ payload, secret, timestamp });

describe("webhook secrets", () => {
  it("drops spaces, line breaks and quotes pasted around a value", () => {
    expect(webhookSecrets({ STRIPE_PLATFORM_WEBHOOK_SECRET: `  "${SECRET}"\n` })).toEqual([SECRET]);
  });
  it("keeps both endpoints' secrets and skips empty ones", () => {
    expect(webhookSecrets({ STRIPE_WEBHOOK_SECRET: "whsec_a", STRIPE_PLATFORM_WEBHOOK_SECRET: " " })).toEqual(["whsec_a"]);
  });
});

describe("verifying a delivery", () => {
  it("accepts an event signed with either secret", () => {
    const r = verifyStripeEvent(stripe, payload, signed(), ["whsec_other", SECRET]);
    expect("event" in r && r.event.id).toBe("evt_1");
  });
  it("accepts once a pasted secret is cleaned up", () => {
    const r = verifyStripeEvent(stripe, payload, signed(), webhookSecrets({ STRIPE_PLATFORM_WEBHOOK_SECRET: `${SECRET}\n` }));
    expect("event" in r).toBe(true);
  });
  it("says when the signature doesn't match", () => {
    const r = verifyStripeEvent(stripe, payload, signed("whsec_someoneelse"), [SECRET]);
    expect("problem" in r && r.problem).toBe("signature does not match this server's signing secret");
  });
  it("says when the secret isn't a signing secret", () => {
    const r = verifyStripeEvent(stripe, payload, signed(), ["sk_test_wrongthing"]);
    expect("problem" in r && r.problem).toBe("secret is not a whsec_ signing secret");
  });
  it("says when the header is missing", () => {
    const r = verifyStripeEvent(stripe, payload, "", [SECRET]);
    expect("problem" in r && r.problem).toBe("no signature header");
  });
  it("says when the signature is too old", () => {
    const r = verifyStripeEvent(stripe, payload, signed(SECRET, Math.floor(Date.now() / 1000) - 3600), [SECRET]);
    expect("problem" in r && r.problem).toBe("signature too old");
  });
});
