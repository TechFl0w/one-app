import "server-only";
import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { stripeClient, stripeConfigured } from "./payments";
import { aiMarkup } from "./aiMarkup";

/**
 * Buying more AI credit for a business, through Stripe Checkout on Tailor Waves' own Stripe account
 * (not the business's connected account). Paid sessions become ai_credits rows; the session id is
 * unique there, so the return page and the webhook can both record it safely.
 */

/**
 * What owners can buy: $10, $25 or $50 of assistant use, at the shop's price (see billing/markup).
 * The credit is stored as the AI cost it buys (pack ÷ markup), like ai_usage, rounded down to the cent.
 */
export const CREDIT_PACKS = [10, 25, 50] as const;
export const creditFor = (pack: number, markup: number) => Math.floor((pack / (markup >= 1 ? markup : 1)) * 100 + 1e-9) / 100;
export const creditsForSale = () => stripeConfigured();

const KIND = "ai_credit";

/** A Stripe Checkout page for one pack; the owner comes back to Settings afterwards. */
export async function creditCheckout(businessId: string, pack: number, origin: string): Promise<string> {
  if (!CREDIT_PACKS.includes(pack as (typeof CREDIT_PACKS)[number])) throw new Error("Pick one of the amounts.");
  const credit = creditFor(pack, await aiMarkup(businessId));
  const back = `${origin}/b/${businessId}/settings`;
  const session = await stripeClient().checkout.sessions.create({
    mode: "payment",
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: pack * 100, product_data: { name: `Tailor Waves AI credit: $${pack} of assistant use` } } }],
    metadata: { kind: KIND, business_id: businessId, credit_usd: String(credit), paid_usd: String(pack) },
    payment_intent_data: { metadata: { kind: KIND, business_id: businessId } },
    success_url: `${back}?credit={CHECKOUT_SESSION_ID}`,
    cancel_url: back,
  });
  if (!session.url) throw new Error("Stripe didn’t return a payment page");
  return session.url;
}

/** Is this one of our AI credit sessions (not a payment taken for a business's customer)? */
export const isCreditSession = (s: Pick<Stripe.Checkout.Session, "metadata">) => s.metadata?.kind === KIND;

/** Records a paid credit session as credit (AI cost). Returns the dollars added, or 0 if not paid / already added. */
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

/** Back from Checkout: look the session up at Stripe (never trust the address) and record it. `price` is what the owner paid. */
export async function creditFromReturn(admin: SupabaseClient, businessId: string, sessionId: string): Promise<{ added: number; paid: boolean; price: number | null }> {
  if (!/^cs_[A-Za-z0-9_]{8,200}$/.test(sessionId)) return { added: 0, paid: false, price: null };
  const s = await stripeClient().checkout.sessions.retrieve(sessionId);
  if (!isCreditSession(s) || s.metadata?.business_id !== businessId) return { added: 0, paid: false, price: null };
  const price = Number(s.metadata?.paid_usd);
  return { added: await grantCredit(admin, s, businessId), paid: s.payment_status === "paid", price: price > 0 ? price : null };
}
