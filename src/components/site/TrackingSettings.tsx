"use client";

import { useActionState } from "react";
import type { SiteTracking } from "@/schema/blueprint";
import { ServerEventsSettings } from "./ServerEventsSettings";

type State = { ok?: boolean; message?: string };

/** Settings › Website › Ads & tracking: the ad platforms' ids; leads and bookings then count as conversions in their ad reports. */
export function TrackingSettings({ tracking, action }: { tracking?: SiteTracking; action: (prev: State, form: FormData) => Promise<State> }) {
  const [state, submit, pending] = useActionState(action, {});
  const field = (name: keyof SiteTracking, label: string, placeholder: string, help: string) => (
    <div>
      <label className="label" htmlFor={`t-${name}`}>{label}</label>
      <input id={`t-${name}`} name={name} className="input num" defaultValue={(tracking?.[name] as string | undefined) ?? ""} placeholder={placeholder} autoComplete="off" spellCheck={false} />
      <p className="mt-1 text-[12px] text-faint">{help}</p>
    </div>
  );
  return (
    <div className="grid max-w-2xl gap-4">
    <form action={submit} className="card">
      <div className="border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold">Ads & tracking</h2>
        <p className="mt-0.5 text-[13px] text-muted">Paste the ids from your ad accounts. Your website, landing pages and booking page then report visits, leads (contact form) and bookings to them, so your ads can measure and find more people like your customers. The pixels get only that something happened — never names, emails or phone numbers.</p>
      </div>
      <div className="grid gap-4 p-5">
        {field("metaPixel", "Meta Pixel (Facebook & Instagram ads)", "123456789012345", "Meta Events Manager › Data sources › your pixel. Sends PageView, Lead and Schedule.")}
        {field("googleTag", "Google tag (Analytics or Ads)", "G-XXXXXXXXXX", "Google Analytics › Admin › Data streams, or Google Ads › Tools › Google tag. Sends page views, generate_lead and book_appointment.")}
        {field("googleAdsConversion", "Google Ads conversion (optional)", "AW-1234567890/AbC-D_efG", "Google Ads › Goals › Conversions › your conversion › Tag setup (the send_to value). Counted on every lead and booking.")}
        {field("tiktokPixel", "TikTok Pixel", "C4ABCDEF1234567890", "TikTok Ads Manager › Tools › Events › Web events. Sends page views, Lead and Schedule.")}
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="askConsent" defaultChecked={tracking?.askConsent !== false} className="mt-0.5 h-4 w-4 accent-[var(--accent)]" />
          <span>
            Ask visitors first
            <span className="block text-[12px] text-faint">A small “Accept / No thanks” bar; nothing loads until they accept. Required in the EU, UK and several other places — keep it on unless you’re sure you don’t need it.</span>
          </span>
        </label>
        {state.message && (
          <p role={state.ok ? "status" : "alert"} className={`rounded-md px-3 py-2 text-sm ${state.ok ? "bg-accent-tint text-accent" : "bg-bad/10 text-bad"}`}>{state.message}</p>
        )}
      </div>
      <div className="flex justify-end border-t border-line px-4 py-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      </div>
    </form>
    <ServerEventsSettings tracking={tracking} />
    </div>
  );
}
