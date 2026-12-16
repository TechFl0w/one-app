import Link from "next/link";
import { ArrowLeft, ArrowRight, CalendarDays, Check, CreditCard, File, Files, Globe, LayoutTemplate, PartyPopper, PenLine } from "lucide-react";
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
import { sitePreviewUrl } from "@/server/sitePreview";
import { loadImport } from "@/server/websiteImport";
import { draftBlueprint } from "@/engine/siteDraft";
import { layoutOf } from "@/engine/siteOldPages";
import { SitePreview } from "@/components/site/SitePreview";
import { publishFromSetup, setWebsiteLayout } from "./actions";

type StepId = "website" | "payments" | "calendar";

/**
 * Right after the app is built: the few things that make it work for real, one at a time — a website
 * first (Stripe asks for one), then getting paid online, then bookings in your own calendar.
 * The menu's "Finish setting up" comes back here until they're done.
 */
export default async function WelcomePage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { businessId } = await params;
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

  // The website step, before it's published: the website as it will go live, and where it came from.
  const reviewing = current.id === "website" && !!bp.site && !bp.site.enabled && canManage;
  const shown = reviewing ? draftBlueprint(bp).site : undefined;
  const layout = layoutOf(shown);
  const saved = reviewing ? await loadImport(supabase, businessId).catch(() => null) : null;
  const fromSite = saved ? saved.imported.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") : null;

  // The calendar step's private link for every booking (owners and admins only: it shows client names).
  const feed = current.id === "calendar" && sc && canManage ? await ensureFeed(tenantDb(businessId), businessId, null).then(feedUrl).catch(() => null) : null;

  return (
    <div className={`mx-auto ${reviewing ? "max-w-6xl" : "max-w-2xl"}`}>
      <div className="mb-5">
        <p className="flex items-center gap-1.5 text-xs font-medium text-accent"><PartyPopper className="h-3.5 w-3.5" /> Your app is ready</p>
        <h1 className="mt-1 text-[22px] font-semibold tracking-[-0.02em]">{steps.length === 3 ? "Three steps" : "Two steps"} and you’re open for business</h1>
        <p className="mt-1 text-sm text-muted">One at a time. You can skip any of them; they wait under “Finish setting up” in the menu.</p>
      </div>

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
            <div className="space-y-5">
              <p className="text-sm text-muted">
                {fromSite ? <>We made your website from <span className="font-medium text-ink">{fromSite}</span>: your words, photos and pages. </> : "We made your website from your details. "}
                Only you can see it until you publish it. Click around it below, choose one page or a full website, and try another template if you like.
              </p>

              <div>
                <p className="mb-2 text-sm font-medium">Pages</p>
                <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Pages">
                  {([
                    { id: "one", label: "One page", hint: "Everything on the home page, one part under the other.", icon: File },
                    { id: "pages", label: "Full website", hint: "A home page with a few of each, and a page of its own for services, work, about and contact.", icon: Files },
                  ] as const).map((l) => {
                    const on = layout === l.id;
                    return (
                      <form key={l.id} action={setWebsiteLayout.bind(null, businessId, l.id)}>
                        <button role="radio" aria-checked={on} disabled={on} className={`flex h-full w-full items-start gap-3 rounded-lg border bg-card p-3 text-left ${on ? "border-accent ring-2 ring-accent" : "border-line hover:border-accent"}`}>
                          <l.icon className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold">{l.label}</span>
                            <span className="mt-0.5 block text-[13px] text-muted">{l.hint}</span>
                          </span>
                          <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${on ? "border-accent bg-accent text-on-accent" : "border-line"}`}>{on && <Check className="h-3 w-3" />}</span>
                        </button>
                      </form>
                    );
                  })}
                </div>
              </div>

              <SitePreview
                key={`${layout}:${bp.version}`}
                businessId={businessId}
                pages={[{ id: "", name: "Home" }, ...(shown?.pages ?? []).map((p) => ({ id: p.id, name: `${p.menu || p.title} (/${p.slug})` }))]}
                initialPage=""
                hasDraft={false}
                changed={false}
                editBase={`${base}/website`}
                hidden
                shareUrl={page ? sitePreviewUrl(page.slug, businessId) : null}
                start={bp.site.draft ? "draft" : "live"}
              />

              <div className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-4">
                <form action={publishFromSetup.bind(null, businessId)}>
                  <button className="btn-primary">Publish my website</button>
                </form>
                <Link className="btn-ghost" href={`${base}/website/setup?then=welcome`}><LayoutTemplate className="h-4 w-4" /> Try another template</Link>
                <Link className="btn-ghost" href={`${base}/website`}><PenLine className="h-4 w-4" /> Change words and photos</Link>
                <p className="w-full text-[13px] text-muted">Stripe checks your website in the next step, so publish it before you set up payments. You can keep changing it after.</p>
              </div>
            </div>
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
