import { getBusinessContext } from "@/server/context";
import { getAccount, stripeConfigured } from "@/server/payments";
import { PaymentsSettings } from "@/components/payments/PaymentsSettings";
import { PaymentsList, type PaymentRow } from "@/components/payments/PaymentsList";
import { createPaymentLink, paymentsOnboardingSecret, refreshPaymentsStatus, refundPaymentAction, saveDepositRule, stopRecurringAction } from "../../payment-actions";
import { keepStaffOut } from "@/server/settingsAccess";

/** Settings › Payments: every payment (with "+ New payment link"), then the Stripe account and deposit rule. */
export default async function PaymentsSettingsPage({ params }: PageProps<"/b/[businessId]/settings/payments">) {
  const { businessId } = await params;
  await keepStaffOut(businessId);
  const { supabase, blueprint } = await getBusinessContext(businessId);
  const acct = await getAccount(supabase, businessId).catch(() => null);
  const sc = blueprint.scheduling;
  // RLS: only owners and admins can read payments; everyone else gets an empty list.
  const { data } = acct
    ? await supabase
        .from("payments")
        .select("id, kind, amount, currency, description, status, created_at, paid_at, checkout_url, payment_intent_id, subscription_status, current_period_end, parent_id, interval")
        .eq("business_id", businessId)
        .order("created_at", { ascending: false })
        .limit(300)
    : { data: null };
  const payments = (data ?? []).map((p) => ({ ...p, amount: Number(p.amount) })) as PaymentRow[];
  const settings = (
    <PaymentsSettings
      publishableKey={process.env.STRIPE_SECRET_KEY ? (process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? null) : null}
      status={{ connected: !!acct, chargesEnabled: !!acct?.chargesEnabled, payoutsEnabled: !!acct?.payoutsEnabled }}
      deposit={sc?.deposit ?? null}
      canHold={!!(sc?.statuses.held && sc.bookings.holdUntil)}
      getSecret={paymentsOnboardingSecret.bind(null, businessId)}
      refresh={refreshPaymentsStatus.bind(null, businessId)}
      saveDeposit={saveDepositRule.bind(null, businessId)}
    />
  );
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Payments</h1>
        <p className="mt-1 text-sm text-muted">Deposits, invoices paid online, payment links and recurring charges, all through your own Stripe account.</p>
      </div>
      {stripeConfigured() && acct && (
        <PaymentsList
          payments={payments}
          currency={(blueprint.business.currency ?? process.env.DEFAULT_CURRENCY ?? "CAD").toUpperCase()}
          canCharge={acct.chargesEnabled}
          create={createPaymentLink.bind(null, businessId)}
          refund={refundPaymentAction.bind(null, businessId)}
          stop={stopRecurringAction.bind(null, businessId)}
        />
      )}
      {settings}
    </div>
  );
}
