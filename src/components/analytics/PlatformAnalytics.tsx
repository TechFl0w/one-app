"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  analyticsLocation,
  analyticsTitle,
  asksConsentOn,
  consentCookie,
  consentCookieDomain,
  consentState,
  gaMeasurementId,
  isPlatformHost,
  readConsent,
  tracksPath,
  type Consent,
} from "@/engine/platformAnalytics";

/** One Google Analytics property per environment: set NEXT_PUBLIC_GA_MEASUREMENT_ID in Vercel (Preview for staging, Production for live). */
const ID = gaMeasurementId(process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID);
const APP_URL = process.env.NEXT_PUBLIC_APP_URL;
/** Fired by "Cookie settings" buttons to ask again. */
const ASK_AGAIN = "tw:cookie-settings";

type Gtag = (...args: unknown[]) => void;
type W = Window & { dataLayer?: unknown[]; gtag?: Gtag; __twAnalytics?: boolean };

/** This page is one of ours (not a business's), on our own address, and not inside a frame. */
function ours(): boolean {
  try {
    return window.self === window.top && isPlatformHost(window.location.host, APP_URL) && tracksPath(window.location.pathname);
  } catch {
    return false;
  }
}

/** Google's standard loader, written out (no inline scripts): consent first, then the tag. */
function start() {
  const w = window as W;
  if (!ID || w.__twAnalytics) return;
  w.__twAnalytics = true;
  w.dataLayer = w.dataLayer || [];
  if (!w.gtag)
    w.gtag = function () {
      // gtag.js reads its commands as `arguments` objects, not arrays.
      // eslint-disable-next-line prefer-rest-params
      w.dataLayer!.push(arguments);
    };
  // Without a yes, Google gets cookieless pings only (no analytics cookies): visits still count.
  w.gtag("consent", "default", { ...consentState(readConsent(document.cookie)), wait_for_update: 500 });
  const s = document.createElement("script");
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ID)}`;
  document.head.appendChild(s);
  w.gtag("js", new Date());
  // Page views are sent by hand (below), with ids and tokens taken out of the address.
  w.gtag("config", ID, { send_page_view: false });
}

/** The referrer with our own ids and tokens taken out; another site's only as its address's origin. */
function referrer(): string | undefined {
  try {
    if (!document.referrer) return undefined;
    const r = new URL(document.referrer);
    return isPlatformHost(r.host, APP_URL) ? analyticsLocation(r.origin, r.pathname, "") : `${r.origin}/`;
  } catch {
    return undefined;
  }
}

function pageView() {
  const w = window as W;
  const { origin, pathname, search } = window.location;
  w.gtag?.("set", { page_location: analyticsLocation(origin, pathname, search), page_title: analyticsTitle(pathname, document.title), page_referrer: referrer() });
  w.gtag?.("event", "page_view", { send_to: ID });
}

/** A Tailor Waves moment worth counting (e.g. "create_app"), once Analytics is running on this page. */
export function trackPlatform(event: string) {
  const w = window as W;
  if (!ID || !w.__twAnalytics) return;
  try {
    w.gtag?.("event", event, { send_to: ID });
  } catch {
    // A blocked tag never breaks the app.
  }
}

/** Google's own cookies (_ga, _ga_<id>) are removed when someone takes back a yes. */
function forgetGoogleCookies(domain?: string) {
  for (const c of document.cookie.split(";")) {
    const name = c.split("=")[0].trim();
    if (!name.startsWith("_ga")) continue;
    document.cookie = `${name}=; Path=/; Max-Age=0`;
    if (domain) document.cookie = `${name}=; Path=/; Max-Age=0; Domain=${domain}`;
  }
}

const noop = () => () => {};
const clientConsent = () => readConsent(document.cookie) ?? "unset";

/**
 * Google Analytics for Tailor Waves' own pages (the landing page, sign-in, onboarding, legal pages
 * and the app), with a cookie question the first time. Does nothing when no measurement id is set,
 * on business websites and booking pages, and inside frames.
 */
export function PlatformAnalytics() {
  const path = usePathname();
  const stored = useSyncExternalStore(noop, clientConsent, () => "pending");
  const [choice, setChoice] = useState<Consent | "ask" | null>(null);

  // A page view for every screen (client-side navigation included).
  useEffect(() => {
    if (!ID || !ours()) return;
    start();
    pageView();
  }, [path]);

  useEffect(() => {
    const again = () => setChoice("ask");
    window.addEventListener(ASK_AGAIN, again);
    return () => window.removeEventListener(ASK_AGAIN, again);
  }, []);

  if (!ID || stored === "pending") return null;
  const asking = choice === "ask" || (choice === null && stored === "unset");
  if (!asking || !ours() || !asksConsentOn(window.location.pathname)) return null;

  const decide = (v: Consent) => {
    const secure = window.location.protocol === "https:";
    const domain = consentCookieDomain(window.location.host, APP_URL);
    document.cookie = consentCookie(v, domain, secure);
    // A browser that refuses the shared cookie still keeps the choice for this address.
    if (readConsent(document.cookie) !== v) document.cookie = consentCookie(v, undefined, secure);
    const w = window as W;
    if (w.__twAnalytics) w.gtag?.("consent", "update", consentState(v));
    if (v === "no") forgetGoogleCookies(domain);
    setChoice(v);
  };

  return (
    <div role="dialog" aria-label="Cookies" className="fixed inset-x-0 bottom-0 z-50 p-3 sm:p-4">
      <div className="card mx-auto flex max-w-2xl flex-col gap-3 p-4 text-sm sm:flex-row sm:items-center">
        <p className="flex-1 text-muted">
          We use cookies to see how people find and use Tailor Waves.{" "}
          <Link href="/legal/privacy#cookies" className="underline hover:text-ink">Privacy policy</Link>
        </p>
        <div className="flex shrink-0 gap-2">
          <button type="button" className="btn-ghost" onClick={() => decide("no")}>No thanks</button>
          <button type="button" className="btn-primary" onClick={() => decide("yes")}>Accept</button>
        </div>
      </div>
    </div>
  );
}

/** "Cookie settings": asks the visitor again. Hidden when Analytics isn't set up. */
export function CookieSettingsButton({ className }: { className?: string }) {
  if (!ID) return null;
  return (
    <button type="button" className={className ?? "underline hover:text-ink"} onClick={() => window.dispatchEvent(new Event(ASK_AGAIN))}>
      Cookie settings
    </button>
  );
}
