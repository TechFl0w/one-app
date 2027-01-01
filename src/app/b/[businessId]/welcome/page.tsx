import Link from "next/link";
import { ownersOnlyPage } from "@/server/settingsAccess";
import { AskedCard } from "@/components/onboarding/AskedCard";
import { ArrowLeft, ArrowRight, CalendarDays, Check, CreditCard, Globe, PartyPopper } from "lucide-react";
import { redirect } from "next/navigation";
import { getBusinessContext } from "@/server/context";
import { getAccount, stripeConfigured } from "@/server/payments";
import { bookingPageUrl, ensureBookingPage } from "@/server/bookingPage";
import { siteUrlsFor } from "@/server/siteDomain";
import { webPresence } from "@/server/webPresence";
import { ensureFeed, feedUrl } from "@/server/calendarFeeds";
import { googleConfigured } from "@/integrations/googleCalendar";
import { tenantDb } from "@/lib/supabase/tenant";
import { PaymentsSettings } from "@/components/payments/PaymentsSettings";
import { CalendarSubscribe } from "@/components/setup/CalendarSubscribe";
import { paymentsOnboardingSecret, refreshPaymentsStatus, saveDepositRule } from "../payment-actions";

type StepId = "website" | "payments" | "calendar";

/**
 * Right after the app is built: the few things that make it work for real, one at a time — a website
 * first (Stripe asks for one), then getting paid online, then bookings in your own calendar.
 * The menu's "Finish setup" row comes back here until they're done.
 */
export default async function WelcomePage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { businessId } = await params;
  await ownersOnlyPage(businessId);
  const sp = await searchParams;
  const { supabase, blueprint: bp, userId } = await getBusinessContext(businessId);
  const base = `/b/${businessId}`;
  const sc = bp.scheduling;
  const [acct, page, siteUrls, presence, role] = await Promise.all([
    getAccount(supabase, businessId).catch(() => null),
    ensureBookingPage(supabase, businessId, bp.business.name).catch(() => null),
    bp.site ? siteUrlsFor(supabase, businessId).catch(() => null) : null,
    webPresence(supabase, bp, businessId).catch(() => ({ url: null, kind: null })),
    supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId ?? "").maybeSingle().then((r) => (r.data?.role as string | undefined) ?? null),
  ]);
  const canManage = !!role && ["owner", "admin"].includes(role);
  const invoices = bp.documents?.some((d) => d.kind === "invoice");
  const paid = !!acct?.chargesEnabled;
  const why = sc && invoices ? "Clients pay deposits when they book and pay invoices from the link you send." : sc ? "Clients pay a deposit when they book online, so fewer no-shows." : invoices ? "Clients pay your invoices by card from the link you send, no more chasing." : "Send payment links and take card payments.";

  const steps: { id: StepId; title: string; icon: typeof Check; done: boolean }[] = [
    { id: "website", title: "Your website", icon: Globe, done: !!bp.site?.enabled },
    { id: "payments", title: "Get paid online", icon: CreditCard, done: paid },
    ...(sc ? [{ id: "calendar" as const, title: "Your calendar", icon: CalendarDays, done: false }] : []),
  ];
  const asked = steps.find((s) => s.id === sp.step);
  const current = asked ?? steps.find((s) => !s.done) ?? steps[steps.length - 1];
  const at = steps.indexOf(current);
  const prev = steps[at - 1];
  const next = steps[at + 1];
  const href = (s: { id: StepId }) => `${base}/welcome?step=${s.id}`;
  const Icon = current.icon;

  // The website step, before it's published: looked over in the website editor, the assistant beside it.
  if (current.id === "website" && bp.site && !bp.site.enabled && canManage) redirect(`${base}/website?setup=1`);

  // The calendar step's private link for every booking (owners and admins only: it shows client names).
  const feed = current.id === "calendar" && sc && canManage ? await ensureFeed(tenantDb(businessId), businessId, null).then(feedUrl).catch(() => null) : null;

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-5">
        <p className="flex items-center gap-1.5 text-xs font-medium text-accent"><PartyPopper className="h-3.5 w-3.5" /> Your app is ready</p>
        <h1 className="mt-1 text-[22px] font-semibold tracking-[-0.02em]">{steps.length === 3 ? "Three steps" : "Two steps"} and you’re open for business</h1>
        <p className="mt-1 text-sm text-muted">One at a time. You can skip any of them; they wait under “Finish setup” at the bottom of the menu.</p>
      </div>

      {bp.business.asked && canManage && <AskedCard asked={bp.business.asked} />}

      <nav aria-label="Setup steps" className="mb-4 flex gap-2">
        {steps.map((s, i) => {
          const on = s.id === current.id;
          return (
            <Link
              key={s.id}
              href={href(s)}
              aria-current={on ? "step" : undefined}
              className={`flex min-w-0 flex-1 items-center gap-2 rounded-md border px-3 py-2 text-sm ${on ? "border-ink/40 bg-card font-semibold text-ink" : "border-line text-muted hover:text-ink"}`}
            >
              <span className={`num flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-medium ${s.done ? "bg-accent text-on-accent" : on ? "bg-ink text-ground" : "border border-line bg-ground text-muted"}`}>{s.done ? <Check className="h-3 w-3" /> : i + 1}</span>
              <span className="truncate">{s.title}</span>
            </Link>
          );
        })}
      </nav>

      <section className="card p-5">
        <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold"><Icon className="h-4 w-4 text-muted" /> {current.title}</h2>

        {current.id === "website" &&
          (bp.site?.enabled ? (
            <div className="space-y-2 text-sm text-muted">
              <p>
                Your website is live
                {siteUrls?.home ? (
                  <>
                    {" "}at <a className="font-medium text-ink hover:underline" href={siteUrls.home} target="_blank" rel="noopener noreferrer">{siteUrls.home.replace(/^https?:\/\//, "")}</a>
                  </>
                ) : null}
                . Stripe will use this address in the next step.
              </p>
              <p><Link className="font-medium text-accent hover:underline" href={`${base}/website`}>Edit your website</Link></p>
            </div>
          ) : bp.site && !canManage ? (
            <p className="text-sm text-muted">Your website is made and waiting to be published. The owner or an admin publishes it.</p>
          ) : bp.site ? (
            <p><Link className="btn-primary" href={`${base}/website?setup=1`}>Look over your website</Link></p>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-muted">Pick a template, choose your colours, fonts and photos, and see it come together with your real details before it’s built. Stripe asks for a website when you set up payments next, so this comes first.</p>
              <Link className="btn-primary" href={`${base}/website/setup?then=welcome`}>Make my website</Link>
              <ul className="space-y-1 text-[13px] text-muted">
                <li>Already have a website? Skip this step and give Stripe its address in the next one.</li>
                {presence.kind === "booking" && <li>Not right now? Your booking page works as your web address for Stripe until you have a website.</li>}
                {!presence.kind && <li>Not right now? No problem: we’ll tell Stripe what you sell instead.</li>}
              </ul>
            </div>
          ))}

        {current.id === "payments" &&
          (paid ? (
            <p className="text-sm text-muted">Payments are on. {why}</p>
          ) : !stripeConfigured() ? (
            <p className="text-sm text-muted">Online payments aren’t switched on for this server yet.</p>
          ) : (
            <div className="space-y-4">
              {sp.published === "1" && bp.site?.enabled && <p role="status" className="rounded-md bg-accent-tint px-3 py-2 text-[13px] text-accent">Your website is live.</p>}
              <p className="text-sm text-muted">{why} Money goes to your bank account; Stripe takes its usual card fee.</p>
              <div className="rounded-md border border-line-soft bg-ground px-4 py-3 text-[13px]">
                <p className="mb-1 font-semibold">Before you start</p>
                <ul className="list-disc space-y-1 pl-4 text-muted">
                  <li>Have your bank details and photo ID handy.</li>
                  {presence.url ? (
                    <li>
                      Stripe asks for your website. We’ve filled in your {presence.kind === "website" ? "website" : "booking page"}, <span className="font-medium text-ink">{presence.url.replace(/^https?:\/\//, "")}</span>, so you can leave it as it is.
                    </li>
                  ) : (
                    <li>
                      Stripe asks for a website. You don’t need one: we’ve told Stripe what you sell instead.
                      {" "}<Link className="font-medium text-accent hover:underline" href={href({ id: "website" })}>{bp.site ? "Publish your website first" : "Make a website first"}</Link>
                    </li>
                  )}
                </ul>
              </div>
              <PaymentsSettings
                publishableKey={process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? null}
                status={{ connected: !!acct, chargesEnabled: !!acct?.chargesEnabled, payoutsEnabled: !!acct?.payoutsEnabled }}
                deposit={sc?.deposit ?? null}
                canHold={!!(sc?.statuses.held && sc.bookings.holdUntil)}
                getSecret={paymentsOnboardingSecret.bind(null, businessId)}
                refresh={refreshPaymentsStatus.bind(null, businessId)}
                saveDeposit={saveDepositRule.bind(null, businessId)}
                showDeposits={false}
              />
            </div>
          ))}

        {current.id === "calendar" &&
          (feed ? (
            <CalendarSubscribe url={feed} name={bp.business.name} settingsHref={`${base}/settings/integrations/calendar`} googleTwoWay={googleConfigured()} />
          ) : (
            <p className="text-sm text-muted">Ask the business owner for the calendar link: it shows every booking with client names, so only owners and admins can get it.</p>
          ))}
      </section>

      <div className="mt-4 flex items-center justify-between gap-3">
        {prev ? <Link href={href(prev)} className="btn-ghost"><ArrowLeft className="h-4 w-4" /> Back</Link> : <span />}
        {next ? (
          <Link href={href(next)} className={current.done ? "btn-primary" : "btn-ghost"}>{current.done ? `Next: ${next.title}` : "Skip for now"} <ArrowRight className="h-4 w-4" /></Link>
        ) : (
          <Link href={base} className="btn-primary">Go to my app <ArrowRight className="h-4 w-4" /></Link>
        )}
      </div>
      {page && sc && current.id === "website" && !bp.site && (
        <p className="mt-6 text-center text-xs text-muted">
          Your booking page is ready too: <a className="text-accent hover:underline" href={bookingPageUrl(page.slug)} target="_blank" rel="noopener noreferrer">{bookingPageUrl(page.slug).replace(/^https?:\/\//, "")}</a>
        </p>
      )}
    </div>
  );
}
