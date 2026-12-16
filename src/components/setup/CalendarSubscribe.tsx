"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { calendarLinks } from "@/engine/calendarLinks";

type App = "google" | "apple" | "outlook";
const APPS: { id: App; label: string; hint: string }[] = [
  { id: "google", label: "Google Calendar", hint: "Gmail, Android" },
  { id: "apple", label: "Apple Calendar", hint: "iPhone, iPad, Mac" },
  { id: "outlook", label: "Outlook", hint: "Outlook.com, Microsoft 365" },
];

/**
 * Setup's calendar step: pick the calendar you use, it opens there to subscribe. One private link
 * for every booking; per-person links and Google two-way live in Settings › Integrations › Calendar.
 */
export function CalendarSubscribe({ url, name, settingsHref, googleTwoWay }: { url: string; name: string; settingsHref?: string; googleTwoWay: boolean }) {
  const links = calendarLinks(url, name);
  const [picked, setPicked] = useState<App | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-4">
      <p className="text-sm font-medium">Which calendar do you use?</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {APPS.map((a) => (
          <a
            key={a.id}
            href={links[a.id]}
            {...(a.id === "apple" ? {} : { target: "_blank", rel: "noopener noreferrer" })}
            onClick={() => setPicked(a.id)}
            className={`rounded-lg border px-4 py-3 text-left transition-colors ${picked === a.id ? "border-accent bg-accent-tint" : "border-line bg-card hover:border-ink/30"}`}
          >
            <span className="block text-sm font-semibold">{a.label}</span>
            <span className="block text-xs text-muted">{a.hint}</span>
          </a>
        ))}
      </div>
      {picked && (
        <p role="status" className="rounded-md bg-accent-tint px-3 py-2 text-[13px] text-accent">
          {picked === "apple" ? "Your calendar app should open: tap Subscribe." : picked === "google" ? "Google Calendar opened in a new tab: click Add." : "Outlook opened in a new tab: click Import."} Your bookings then show up next to your own appointments{picked === "google" || picked === "outlook" ? "; new ones can take a few hours to appear" : ""}.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span>Another calendar app?</span>
        <button
          type="button"
          className="btn-ghost px-2.5 py-1 text-xs"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? <Check className="h-3.5 w-3.5 text-accent" /> : <Copy className="h-3.5 w-3.5" />} {copied ? "Copied" : "Copy the link"}
        </button>
        <span>and add it as a subscribed calendar. Keep it private: anyone with it can see your bookings.</span>
      </div>
      {settingsHref && <p className="text-xs text-muted">
        {googleTwoWay ? "Want Google to block booking times when you’re busy, or a link for each team member? " : "Want a link for each team member? "}
        <a className="font-medium text-accent hover:underline" href={settingsHref}>Calendar settings</a>
      </p>}
    </div>
  );
}
