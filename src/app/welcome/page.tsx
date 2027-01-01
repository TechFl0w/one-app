import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { CalendarCheck, FileText, Globe, MessageSquare, Repeat, Users } from "lucide-react";
import { FabricBanner, Logo, StitchedMark } from "@/components/brand/Brand";
import { TRIAL_DAYS } from "@/billing/plans";
import { frontDoorOrigin } from "@/engine/frontDoor";
import { frontDoorJsonLd } from "@/engine/frontDoorSeo";
import { CookieSettingsButton } from "@/components/analytics/PlatformAnalytics";

/** The offer, from the app's own trial length so the page never promises more than billing gives. */
const TRIAL = `${TRIAL_DAYS}-day free trial`;
/** The monthly price after the trial, as Daan set it (Dec 14). Charged through the Stripe prices in src/billing/plans.ts. */
const PRICE = "$49";

/** Where search engines and shared links should point: https://tailorwaves.com (the same page also answers on www and the app's /welcome). */
const ORIGIN = frontDoorOrigin(process.env.NEXT_PUBLIC_APP_URL);
/** Led by what shop owners search for; the brand line stays in the heading and the share card. */
const TITLE = "Small business booking, invoices and website | Tailor Waves";
const DESCRIPTION = `Tailor Waves sets up online booking, client records, quotes, invoices and a website for your shop, fitted to how you work. Try it free for ${TRIAL_DAYS} days.`;

/**
 * tailorwaves.com: what Tailor Waves does for a local shop, the free trial, and the way in.
 * Served at the bare domain's home page (src/engine/frontDoor.ts); its links continue on the app's
 * address (plain links to it, so they leave the bare domain in one step). Light and
 * dark like the app. No customer quotes or results here until there are real ones.
 */
export const metadata: Metadata = {
  ...(ORIGIN ? { metadataBase: new URL(ORIGIN), alternates: { canonical: "/" } } : {}),
  title: { absolute: TITLE },
  description: DESCRIPTION,
  // The share card (opengraph-image.png beside this file) for links to tailorwaves.com.
  openGraph: {
    type: "website",
    siteName: "Tailor Waves",
    ...(ORIGIN ? { url: "/" } : {}),
    title: "Tailor Waves: your business, made to measure",
    description: `Tell Tailor Waves how your shop works and it builds the system to run it. Start with a ${TRIAL}.`,
  },
  twitter: { card: "summary_large_image" },
  // Google Search Console's HTML tag check, when that's the way the site is verified (set in Vercel).
  ...(process.env.GOOGLE_SITE_VERIFICATION ? { verification: { google: process.env.GOOGLE_SITE_VERIFICATION } } : {}),
};

const STEPS = [
  { word: "Cut", title: "Describe your business", text: "Say what you sell and how your days run, in your own words. Tailor Waves drafts the pages, fields and records your shop needs." },
  { word: "Baste", title: "Try it on first", text: "Changes show up as a preview first, so you can see them in your own shop. Keep what fits and undo what doesn’t." },
  { word: "Sew", title: "Stitched to last", text: "Apply it and it’s yours. Every change is logged and can be undone, and you can keep adjusting as the shop grows." },
];

const FEATURES = [
  { icon: CalendarCheck, title: "Online booking", text: "A booking page your customers can use any time, linked from your website." },
  { icon: Users, title: "Clients and records", text: "Customers, products, jobs and notes, kept the way your shop works." },
  { icon: FileText, title: "Quotes and invoices", text: "Send them from the app, and let customers pay online." },
  { icon: Globe, title: "Your website", text: "A site for your shop that shows your real services, hours and contact details." },
  { icon: Repeat, title: "Reminders that run themselves", text: "Set up messages and follow-ups once, and they go out when they should." },
  { icon: MessageSquare, title: "An assistant that knows your setup", text: "Ask for a change in plain words, look over the preview, then keep it." },
];

/**
 * Use cases, each shown with a screenshot of the public demo (public/landing/, taken from
 * app.tailorwaves.com/demo with its sample data). Each one opens that same demo, so nothing is
 * shown here that a visitor can't try for themselves.
 */
const USE_CASES = [
  {
    kind: "Salons and spas",
    title: "A day calendar for every chair",
    text: "See who is booked with whom, approve online requests, and keep clients and services in one place.",
    image: { src: "/landing/salon.webp", width: 1200, height: 750, alt: "The Today page of a sample nail salon: revenue and bookings for the day, a calendar by team member, and the next appointments." },
    demo: { href: "/demo?type=salon", label: "Open the salon demo" },
  },
  {
    kind: "Auto repair",
    title: "Every car in the shop, on one board",
    text: "Drop-offs, quotes waiting for the customer’s yes, cars ready for pickup, parts to reorder and money still owed.",
    image: { src: "/landing/auto-repair.webp", width: 1200, height: 750, alt: "The Today page of a sample auto repair shop: cars in the shop, quotes waiting, late jobs, money owed and parts to reorder." },
    demo: { href: "/demo?type=mechanic", label: "Open the auto repair demo" },
  },
  {
    kind: "Landscaping and the trades",
    title: "From quote to paid invoice",
    text: "Jobs on the schedule, quotes out, and invoices past their due date, so nothing slips between site visits.",
    image: { src: "/landing/landscaping.webp", width: 1200, height: 750, alt: "The Today page of a sample landscaping company: jobs starting this week, quotes out and overdue invoices." },
    demo: { href: "/demo?type=contractor", label: "Open the landscaping demo" },
    more: { href: "/demo?type=electrician", label: "or an electrician’s" },
  },
  {
    kind: "Your customers’ side",
    title: "A booking page that’s open all night",
    text: "Customers pick a service, a person and a time, and the booking lands in your calendar.",
    image: { src: "/landing/booking.webp", width: 1200, height: 617, alt: "A sample salon’s booking page, where a customer chooses a service with its length and price." },
    demo: { href: "/book/demo", label: "Try booking a sample appointment" },
  },
];

/** The app's own address: sign-in, onboarding and the demo live there (relative on previews and locally). */
const app = (path: string) => `${(process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")}${path}`;

export default function Welcome() {
  return (
    <div className="flex flex-1 flex-col bg-ground">
      {frontDoorJsonLd(process.env.NEXT_PUBLIC_APP_URL).map((ld, i) => (
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
      ))}
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <Link href="/" aria-label="Tailor Waves home" className="text-ink">
          <Logo size={40} />
        </Link>
        <nav className="flex items-center gap-2">
          <a href={app("/login")} className="btn-ghost">Sign in</a>
          <a href={app("/start")} className="btn-primary hidden sm:inline-flex">Start free</a>
        </nav>
      </header>

      <main className="flex-1">
        <section className="mx-auto grid w-full max-w-6xl items-center gap-10 px-5 pt-8 pb-16 sm:px-8 md:grid-cols-[1.1fr_1fr] md:pt-16 md:pb-24">
          <div>
            <p className="text-[13px] font-medium text-muted">For local shops and small businesses</p>
            <h1 className="mt-3 font-display text-[40px] leading-[1.05] font-semibold tracking-[-0.03em] text-ink sm:text-[56px]">
              Your business, <span className="font-serif font-normal italic tracking-normal">made to measure.</span>
            </h1>
            <p className="mt-5 max-w-xl text-[16px] leading-relaxed text-muted">
              Tell Tailor Waves how your shop works. It builds the system to run it, fitted to you: bookings, clients, products, quotes and
              invoices, and a website your customers can book from.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <a href={app("/start")} className="btn-primary px-5 py-2.5 text-[15px]">Start your free trial</a>
              <a href={app("/demo")} className="btn-ghost px-5 py-2.5 text-[15px]">Try the demo</a>
            </div>
            <p className="mt-3 text-[13px] text-muted">{TRIAL_DAYS} days free, then {PRICE} a month. No card needed to start.</p>
          </div>

          {/* The mark on its fabric, with the preview step it stands for: tacked in, not sewn yet. */}
          <div className="relative">
            <FabricBanner className="min-h-72">
              <div className="flex h-full min-h-72 flex-col justify-between gap-6 p-6 pb-14 sm:p-8 sm:pb-14">
                <StitchedMark size={72} />
                <div className="card max-w-sm p-4 text-ink shadow-pop">
                  <p className="text-[12px] font-medium text-muted">Preview</p>
                  <p className="mt-1 text-sm font-medium">Remind clients to book again five weeks after their last visit.</p>
                  <p className="mt-1 text-[13px] text-muted">Tacked in, not sewn yet.</p>
                  <div className="mt-3 flex gap-2">
                    <span className="btn-primary pointer-events-none px-3 py-1.5 text-[13px]" aria-hidden>Keep</span>
                    <span className="btn-ghost pointer-events-none px-3 py-1.5 text-[13px]" aria-hidden>Undo</span>
                  </div>
                </div>
              </div>
            </FabricBanner>
          </div>
        </section>

        <section className="border-t border-line bg-card">
          <div className="mx-auto w-full max-w-6xl px-5 py-16 sm:px-8 md:py-20">
            <h2 className="font-display text-[28px] font-semibold tracking-[-0.02em] sm:text-[34px]">
              Fitted like a <span className="font-serif font-normal italic tracking-normal">tailor would.</span>
            </h2>
            <ol className="mt-10 grid gap-8 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.word} className="border-t-2 border-dashed border-thread pt-5">
                  <p className="num text-[12px] text-muted">
                    {String(i + 1).padStart(2, "0")} · {s.word}
                  </p>
                  <h3 className="mt-2 text-[17px] font-semibold">{s.title}</h3>
                  <p className="mt-2 text-[14px] leading-relaxed text-muted">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-5 py-16 sm:px-8 md:py-20">
          <h2 className="font-display text-[28px] font-semibold tracking-[-0.02em] sm:text-[34px]">What your shop runs on, in one place</h2>
          <p className="mt-3 max-w-2xl text-[15px] text-muted">Tailor Waves builds what your business needs and leaves out what it doesn’t.</p>
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <li key={f.title} className="card p-5">
                <span className="flex h-9 w-9 items-center justify-center rounded-md bg-accent-tint text-accent">
                  <f.icon className="h-[18px] w-[18px]" aria-hidden />
                </span>
                <h3 className="mt-4 text-[15px] font-semibold">{f.title}</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{f.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="border-t border-line bg-card">
          <div className="mx-auto w-full max-w-6xl px-5 py-16 sm:px-8 md:py-20">
            <h2 className="font-display text-[28px] font-semibold tracking-[-0.02em] sm:text-[34px]">
              One app, <span className="font-serif font-normal italic tracking-normal">cut to fit.</span>
            </h2>
            <p className="mt-3 max-w-2xl text-[15px] text-muted">
              The same Tailor Waves, fitted to four different businesses. Each picture is a sample shop you can open and click around in.
            </p>
            <ul className="mt-12 flex flex-col gap-16 md:gap-20">
              {USE_CASES.map((u, i) => (
                <li key={u.kind} className="grid items-center gap-8 md:grid-cols-[1fr_1.4fr] md:gap-12">
                  <div className={i % 2 ? "md:order-2" : undefined}>
                    <p className="text-[13px] font-medium text-accent">{u.kind}</p>
                    <h3 className="mt-2 font-display text-[22px] font-semibold tracking-[-0.01em] sm:text-[26px]">{u.title}</h3>
                    <p className="mt-3 text-[15px] leading-relaxed text-muted">{u.text}</p>
                    <p className="mt-5 text-[14px]">
                      <a href={app(u.demo.href)} className="font-medium text-accent underline-offset-4 hover:underline">
                        {u.demo.label}
                      </a>
                      {u.more && (
                        <>
                          {" "}
                          <a href={app(u.more.href)} className="text-muted underline-offset-4 hover:text-ink hover:underline">
                            {u.more.label}
                          </a>
                        </>
                      )}
                    </p>
                  </div>
                  <figure className="overflow-hidden rounded-xl border border-line bg-ground shadow-pop">
                    <div className="flex items-center gap-1.5 border-b border-line px-3 py-2" aria-hidden>
                      <span className="h-2 w-2 rounded-full bg-line" />
                      <span className="h-2 w-2 rounded-full bg-line" />
                      <span className="h-2 w-2 rounded-full bg-line" />
                    </div>
                    <Image
                      src={u.image.src}
                      width={u.image.width}
                      height={u.image.height}
                      alt={u.image.alt}
                      sizes="(min-width: 768px) 640px, 100vw"
                      className="block h-auto w-full"
                    />
                  </figure>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="bg-sand">
          <div className="mx-auto flex w-full max-w-6xl flex-col items-start gap-6 px-5 py-16 sm:px-8 md:flex-row md:items-center md:justify-between md:py-20">
            <div>
              <h2 className="font-display text-[28px] font-semibold tracking-[-0.02em] text-ink sm:text-[34px]">
                {TRIAL_DAYS} days, <span className="font-serif font-normal italic tracking-normal">on the house.</span>
              </h2>
              <p className="mt-3 max-w-xl text-[15px] text-ink/75">Try Tailor Waves with your real shop for {TRIAL_DAYS} days, no card needed. After that it’s {PRICE} a month.</p>
            </div>
            <a href={app("/start")} className="btn-primary shrink-0 px-5 py-2.5 text-[15px]">Start your free trial</a>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-start justify-between gap-4 px-5 py-8 text-[13px] text-muted sm:flex-row sm:items-center sm:px-8">
          <span className="text-ink">
            <Logo size={28} />
          </span>
          <nav className="flex flex-wrap gap-x-4 gap-y-1">
            <a href="/legal/terms" className="hover:text-ink">Terms</a>
            <a href="/legal/privacy" className="hover:text-ink">Privacy</a>
            <a href="/legal/security" className="hover:text-ink">Security</a>
            <CookieSettingsButton className="hover:text-ink" />
            <a href={app("/login")} className="hover:text-ink">Sign in</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
