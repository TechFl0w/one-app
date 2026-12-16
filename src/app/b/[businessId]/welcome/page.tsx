import Link from "next/link";
import { ArrowRight, CalendarDays, Check, CreditCard, Globe, PartyPopper } from "lucide-react";
import { getBusinessContext } from "@/server/context";
import { getAccount, stripeConfigured } from "@/server/payments";
import { bookingPageUrl, ensureBookingPage } from "@/server/bookingPage";
import { PaymentsSettings } from "@/components/payments/PaymentsSettings";
import { ShareBookingLink } from "@/components/booking/ShareBookingLink";
import { paymentsOnboardingSecret, refreshPaymentsStatus, saveDepositRule } from "../payment-actions";

/**
 * Right after the app is built: the few things that make it work for real, in order — get paid
 * online (Stripe, right here), share the booking page or website, see bookings in your calendar.
 * The menu's "Finish setting up" comes back here until they're done.
 */
export default async function WelcomePage({ params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  const { supabase, blueprint: bp } = await getBusinessContext(businessId);
  const base = `/b/${businessId}`;
  const [acct, page] = await Promise.all([getAccount(supabase, businessId).catch(() => null), ensureBookingPage(supabase, businessId, bp.business.name).catch(() => null)]);
  const sc = bp.scheduling;
  const invoices = bp.documents?.some((d) => d.kind === "invoice");
  const paid = !!acct?.chargesEnabled;
  const why = sc && invoices ? "Clients pay deposits when they book and pay invoices from the link you send." : sc ? "Clients pay a deposit when they book online, so fewer no-shows." : invoices ? "Clients pay your invoices by card from the link you send — no more chasing." : "Send payment links and take card payments.";

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="mb-2">
        <p className="flex items-center gap-1.5 text-xs font-medium text-accent"><PartyPopper className="h-3.5 w-3.5" /> Your app is ready</p>
        <h1 className="mt-1 text-[22px] font-semibold tracking-[-0.02em]">Three things and you’re open for business</h1>
        <p className="mt-1 text-sm text-muted">Each takes a minute. You can do them later too — they wait under “Finish setting up” in the menu.</p>
      </div>

      <Step n={1} done={paid} icon={CreditCard} title="Get paid online">
        {paid ? (
          <p className="text-sm text-muted">Payments are on. {why}</p>
        ) : !stripeConfigured() ? (
          <p className="text-sm text-muted">Online payments aren’t switched on for this server yet.</p>
        ) : (
          <>
            <p className="mb-4 text-sm text-muted">{why} Money goes to your bank account; Stripe takes its usual card fee. Have your bank details and ID handy.</p>
            <PaymentsSettings
              publishableKey={process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? null}
              status={{ connected: !!acct, chargesEnabled: !!acct?.chargesEnabled, payoutsEnabled: !!acct?.payoutsEnabled }}
              deposit={sc?.deposit ?? null}
              canHold={!!(sc?.statuses.held && sc.bookings.holdUntil)}
              getSecret={paymentsOnboardingSecret.bind(null, businessId)}
              refresh={refreshPaymentsStatus.bind(null, businessId)}
              saveDeposit={saveDepositRule.bind(null, businessId)}
            />
          </>
        )}
      </Step>

      {sc && page ? (
        <Step n={2} done={!!page.enabled} icon={Globe} title="Share your booking page">
          <p className="mb-3 text-sm text-muted">Put it in your Instagram bio, Google profile and WhatsApp. Clients pick a service, a time, and they’re booked.</p>
          <ShareBookingLink url={bookingPageUrl(page.slug)} />
          {!bp.site && <p className="mt-3 text-sm text-muted">Want a website too? <Link className="font-medium text-accent hover:underline" href={`${base}/website/setup`}>Pick a template and design it</Link>. Your services, prices and team fill it in for you.</p>}
        </Step>
      ) : (
        <Step n={2} done={!!bp.site?.enabled} icon={Globe} title="Get a website">
          {bp.site && page ? (
            <p className="text-sm text-muted">
              {bp.site.enabled ? "Your website is live. " : "Your website is built and hidden until you publish it. "}
              <Link className="font-medium text-accent hover:underline" href={`${base}/website`}>{bp.site.enabled ? "Edit it or share the link" : "Look it over and publish it"}</Link>.
            </p>
          ) : (
            <>
              <p className="mb-3 text-sm text-muted">Pick a template, choose your colours, fonts and photos, and see it come together with your real details before it’s built. Messages from its contact form come straight here.</p>
              <Link className="btn-primary" href={`${base}/website/setup`}>Make my website</Link>
            </>
          )}
        </Step>
      )}

      <Step n={3} done={false} icon={CalendarDays} title="See your work in your own calendar">
        <p className="mb-3 text-sm text-muted">Subscribe once from Google, Apple or Outlook and {sc ? "bookings" : "your schedule"} show up next to your own appointments.</p>
        <Link className="btn-ghost" href={`${base}/settings/integrations`}>Get my calendar link</Link>
      </Step>

      <div className="flex justify-end pt-2">
        <Link href={base} className="btn-primary">Go to my app <ArrowRight className="h-4 w-4" /></Link>
      </div>
    </div>
  );
}

function Step({ n, done, icon: Icon, title, children }: { n: number; done: boolean; icon: typeof Check; title: string; children: React.ReactNode }) {
  return (
    <section className="card p-5">
      <div className="mb-3 flex items-center gap-3">
        <span className={`num flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-medium ${done ? "bg-accent text-on-accent" : "border border-line bg-ground text-muted"}`}>{done ? <Check className="h-3.5 w-3.5" /> : n}</span>
        <h2 className="flex items-center gap-2 text-[15px] font-semibold"><Icon className="h-4 w-4 text-muted" /> {title}</h2>
      </div>
      <div className="pl-9">{children}</div>
    </section>
  );
}
