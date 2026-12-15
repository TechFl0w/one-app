"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { SiteTracking as Tracking } from "@/schema/blueprint";
import { googleTagId, hasTracking, trackingCalls, type TrackCall } from "@/engine/tracking";
import { rememberLanding } from "./visit";

/* eslint-disable @typescript-eslint/no-explicit-any -- the platforms' own globals (fbq, gtag, ttq) */
type W = Window & Record<string, any>;
const CONSENT = "one-tracking-consent";

function script(src: string) {
  const s = document.createElement("script");
  s.async = true;
  s.src = src;
  document.head.appendChild(s);
}

/** Each platform's standard loader, written out (no inline scripts): a queue now, its script fetched in the background. */
function load(t: Tracking) {
  const w = window as W;
  if (t.metaPixel && !w.fbq) {
    const n: any = function (...a: unknown[]) {
      if (n.callMethod) n.callMethod(...a);
      else n.queue.push(a);
    };
    w.fbq = n;
    if (!w._fbq) w._fbq = n;
    Object.assign(n, { push: n, loaded: true, version: "2.0", queue: [] });
    script("https://connect.facebook.net/en_US/fbevents.js");
    w.fbq("init", t.metaPixel);
  }
  const google = googleTagId(t);
  if (google && !w.gtag) {
    w.dataLayer = w.dataLayer || [];
    // gtag.js reads its commands as `arguments` objects, not arrays.
    w.gtag = function () {
      // eslint-disable-next-line prefer-rest-params
      w.dataLayer.push(arguments);
    };
    script(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(google)}`);
    w.gtag("js", new Date());
    w.gtag("config", google);
    const ads = t.googleAdsConversion?.split("/")[0];
    if (ads && ads !== google) w.gtag("config", ads);
  }
  if (t.tiktokPixel && !w.ttq) {
    const name = "ttq";
    w.TiktokAnalyticsObject = name;
    const q: any = (w[name] = []);
    const methods = ["page", "track", "identify", "instances", "debug", "on", "off", "once", "ready", "alias", "group", "enableCookie", "disableCookie", "holdConsent", "revokeConsent", "grantConsent"];
    const defer = (o: any, m: string) => {
      o[m] = (...a: unknown[]) => o.push([m, ...a]);
    };
    methods.forEach((m) => defer(q, m));
    q.instance = (id: string) => {
      const e = q._i[id] || [];
      methods.forEach((m) => defer(e, m));
      return e;
    };
    q.load = (id: string, o?: object) => {
      const src = "https://analytics.tiktok.com/i18n/pixel/events.js";
      q._i = q._i || {};
      q._i[id] = [];
      q._i[id]._u = src;
      q._t = q._t || {};
      q._t[id] = +new Date();
      q._o = q._o || {};
      q._o[id] = o || {};
      script(`${src}?sdkid=${encodeURIComponent(id)}&lib=${name}`);
    };
    q.load(t.tiktokPixel);
  }
}

function send(calls: TrackCall[]) {
  const w = window as W;
  for (const c of calls) {
    try {
      if (c.platform === "meta") w.fbq?.(...c.args);
      else if (c.platform === "google") w.gtag?.(...c.args);
      else w.ttq?.[c.args[0] as string]?.(...c.args.slice(1));
    } catch {
      // A blocked or broken tag never breaks the page.
    }
  }
}

const readConsent = () => {
  try {
    return localStorage.getItem(CONSENT);
  } catch {
    return null;
  }
};
const noop = () => () => {};

/**
 * The business's ad pixels (Meta, Google, TikTok) on its public pages: a page view on load, and a
 * lead or booking when one happens (`track()` in ./visit). With askConsent (the default) nothing
 * loads until the visitor accepts; the choice is kept in their browser.
 */
export function SiteTracking({ tracking }: { tracking?: Tracking }) {
  const on = hasTracking(tracking);
  const ask = on && tracking.askConsent !== false;
  const stored = useSyncExternalStore(noop, readConsent, () => "pending");
  const [choice, setChoice] = useState<string | null>(null);
  const consent = choice ?? stored;
  const allowed = on && (!ask || consent === "yes");

  // Which ad or post brought the visitor, kept for this tab and sent only to the business, with a
  // lead or booking (components/site/visit.ts). The ad platforms get nothing from it without a yes.
  useEffect(() => rememberLanding(), []);

  useEffect(() => {
    if (!allowed) return;
    load(tracking);
    send(trackingCalls(tracking, "page"));
    const onTrack = (e: Event) => {
      const d = (e as CustomEvent).detail as { event?: unknown; eventId?: unknown } | string;
      const ev = typeof d === "string" ? d : d?.event;
      const id = typeof d === "object" && typeof d?.eventId === "string" ? d.eventId : undefined;
      if (ev === "lead" || ev === "booking") send(trackingCalls(tracking, ev, id));
    };
    window.addEventListener("one:track", onTrack);
    return () => window.removeEventListener("one:track", onTrack);
  }, [allowed, tracking]);

  const decide = (v: "yes" | "no") => {
    try {
      localStorage.setItem(CONSENT, v);
    } catch {
      // Without storage the choice lasts for this page.
    }
    // Taking back a "yes": the pixels already loaded, so start the page again without them.
    if (v === "no" && consent === "yes") return window.location.reload();
    setChoice(v);
  };
  if (!ask || consent === "pending") return null;
  if (consent === "yes" || consent === "no")
    return (
      <p className="py-4 text-center text-xs">
        {/* Visitors can change their mind any time (privacy policy). */}
        <button type="button" className="text-muted underline hover:text-ink" onClick={() => setChoice("ask")}>
          Cookie settings
        </button>
      </p>
    );
  return (
    <div role="dialog" aria-label="Cookies" className="fixed inset-x-0 bottom-0 z-50 p-3 sm:p-4">
      <div className="card mx-auto flex max-w-2xl flex-col gap-3 p-4 text-sm sm:flex-row sm:items-center">
        <p className="flex-1 text-muted">We use cookies to see which ads and posts bring people here. Is that OK?</p>
        <div className="flex shrink-0 gap-2">
          <button type="button" className="btn-ghost" onClick={() => decide("no")}>No thanks</button>
          <button type="button" className="btn-primary" onClick={() => decide("yes")}>Accept</button>
        </div>
      </div>
    </div>
  );
}
