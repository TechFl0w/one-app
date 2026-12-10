import "server-only";
import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { stripeClient, stripeConfigured } from "./payments";

/**
 * Buying more AI credit for a business, through Stripe Checkout on Tailor Waves' own Stripe account
 * (not the business's connected account). Paid sessions become ai_credits rows; the session id is
 * unique there, so the return page and the webhook can both record it safely.
 */

/** What owners can buy (USD of AI use). ONE_AI_CREDIT_MARKUP sets the price per dollar (default 1). */
export const CREDIT_PACKS = [10, 25, 50] as const;
export const creditPrice = (credit: number) => {
  const m = Number(process.env.ONE_AI_CREDIT_MARKUP);
  return Math.round(credit * (Number.isFinite(m) && m >= 1 ? m : 1) * 100) / 100;
};
export const creditsForSale = () => stripeConfigured();

const KIND = "ai_credit";

/** A Stripe Checkout page for one pack; the owner comes back to Settings afterwards. */
export async function creditCheckout(businessId: string, credit: number, origin: string): Promise<string> {
  if (!CREDIT_PACKS.includes(credit as (typeof CREDIT_PACKS)[number])) throw new Error("Pick one of the amounts.");
  const back = `${origin}/b/${businessId}/settings`;
  const session = await stripeClient().checkout.sessions.create({
    mode: "payment",
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: Math.round(creditPrice(credit) * 100), product_data: { name: `Tailor Waves AI credit: $${credit}` } } }],
    metadata: { kind: KIND, business_id: businessId, credit_usd: String(credit) },
    payment_intent_data: { metadata: { kind: KIND, business_id: businessId } },
    success_url: `${back}?credit={CHECKOUT_SESSION_ID}`,
    cancel_url: back,
  });
  if (!session.url) throw new Error("Stripe didn’t return a payment page");
  return session.url;
}

/** Is this one of our AI credit sessions (not a payment taken for a business's customer)? */
export const isCreditSession = (s: Pick<Stripe.Checkout.Session, "metadata">) => s.metadata?.kind === KIND;

/** Records a paid credit session as credit. Returns the dollars added, or 0 if not paid / already added. */
export async function grantCredit(admin: SupabaseClient, s: Pick<Stripe.Checkout.Session, "id" | "metadata" | "payment_status">, expectBusiness?: string): Promise<number> {
  if (!isCreditSession(s) || s.payment_status !== "paid") return 0;
  const businessId = s.metadata?.business_id;
  const credit = Number(s.metadata?.credit_usd);
  if (!businessId || !(credit > 0) || (expectBusiness && expectBusiness !== businessId)) return 0;
  const { data, error } = await admin
    .from("ai_credits")
    .upsert({ business_id: businessId, amount_usd: credit, note: "Bought", stripe_session_id: s.id }, { onConflict: "stripe_session_id", ignoreDuplicates: true })
    .select("id");
  if (error) throw new Error(`Could not add the credit: ${error.message}`);
  return data?.length ? credit : 0;
}

/** Back from Checkout: look the session up at Stripe (never trust the address) and record it. */
export async function creditFromReturn(admin: SupabaseClient, businessId: string, sessionId: string): Promise<{ added: number; paid: boolean }> {
  if (!/^cs_[A-Za-z0-9_]{8,200}$/.test(sessionId)) return { added: 0, paid: false };
  const s = await stripeClient().checkout.sessions.retrieve(sessionId);
  if (!isCreditSession(s) || s.metadata?.business_id !== businessId) return { added: 0, paid: false };
  return { added: await grantCredit(admin, s, businessId), paid: s.payment_status === "paid" };
}
