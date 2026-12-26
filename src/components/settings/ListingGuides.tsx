"use client";

import { keepTyped } from "@/lib/keepTyped";
import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { Camera, Check, Copy, MapPin } from "lucide-react";
import { looksLikeGoogleReviewLink, type Listing } from "@/integrations/listings";

const BADGE = "inline-flex items-center gap-1.5 rounded px-1.5 text-xs font-medium leading-[18px] whitespace-nowrap";
const DOT = <span aria-hidden className="h-1.5 w-1.5 rounded-[2px] bg-current" />;
const DONE = "bg-[color-mix(in_srgb,var(--ok)_11%,var(--card))] text-[color-mix(in_srgb,var(--ok)_85%,var(--ink))]";
const TODO = "bg-line-soft text-muted";
const ICON = "flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-ground text-muted";

function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-card p-2 pl-3">
      <code className="min-w-0 flex-1 truncate font-mono text-xs">{url}</code>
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
        {copied ? <Check className="h-3.5 w-3.5 text-accent" /> : <Copy className="h-3.5 w-3.5" />} {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}

/** "I've done this": stored in the setup, so it shows as done for everyone. */
function Tick({ which, done, label, canManage, save }: { which: Listing; done: boolean; label: string; canManage: boolean; save: (which: Listing, done: boolean) => Promise<{ ok: boolean; error?: string }> }) {
  const [on, setOn] = useState(done);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div>
      <label className={`flex items-center gap-2 text-sm font-medium ${canManage ? "cursor-pointer" : "opacity-70"}`}>
        <input
          type="checkbox"
          checked={on}
          disabled={!canManage || pending}
          className="h-4 w-4 accent-[var(--accent)]"
          onChange={(e) => {
            const next = e.target.checked;
            setOn(next);
            setError(null);
            start(async () => {
              const r = await save(which, next);
              if (!r.ok) {
                setOn(!next);
                setError(r.error ?? "Couldn’t save");
              }
            });
          }}
        />
        {label}
      </label>
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
    </div>
  );
}

function Steps({ items }: { items: React.ReactNode[] }) {
  return (
    <ol className="space-y-1.5 text-[13px]">
      {items.map((s, i) => (
        <li key={i} className="flex gap-2">
          <span className="num flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] bg-line-soft text-[11px] text-muted">{i + 1}</span>
          <span className="min-w-0">{s}</span>
        </li>
      ))}
    </ol>
  );
}

const ext = (href: string, text: string) => <a className="font-medium text-accent underline" href={href} target="_blank" rel="noopener noreferrer">{text}</a>;

/**
 * Guided set-ups with no outside connection: put the booking link on the Google Business
 * Profile (and set the review link), and on Instagram and Facebook — with exact steps and a tick.
 */
export function ListingGuides(props: {
  bookingUrl: string | null;
  bookingSettingsHref: string;
  reviewUrl: string | null;
  listings: { google: boolean; instagram: boolean; facebook: boolean };
  canManage: boolean;
  setDone: (which: Listing, done: boolean) => Promise<{ ok: boolean; error?: string }>;
  saveReview: (prev: { ok?: boolean; message?: string }, form: FormData) => Promise<{ ok?: boolean; message?: string }>;
}) {
  const [review, saveReview, saving] = useActionState(props.saveReview, {});
  const googleDone = props.listings.google && !!props.reviewUrl;
  const socialDone = props.listings.instagram && props.listings.facebook;
  const noLink = (
    <p className="rounded-md bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
      You need a booking page first. <Link className="font-medium underline" href={props.bookingSettingsHref}>Set up online booking</Link>
    </p>
  );

  return (
    <>
      <div id="google-business" className="card scroll-mt-24 p-4">
        <div className="flex items-start gap-3">
          <span className={ICON}><MapPin className="h-4 w-4" /></span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold">Google Business Profile</p>
              <span className={`${BADGE} ${googleDone ? DONE : TODO}`}>{DOT}{googleDone ? "Done" : "To do"}</span>
            </div>
            <p className="mt-0.5 text-[13px] text-muted">A Book button on Google Search and Maps, and a review link for review requests. Takes about 5 minutes.</p>
          </div>
        </div>

        <div className="mt-4 space-y-4 rounded-md border border-line-soft bg-ground p-4">
          <div className="space-y-2">
            <p className="text-sm font-semibold">1. Add your booking link to Google</p>
            {props.bookingUrl ? <CopyLink url={props.bookingUrl} /> : noLink}
            <Steps
              items={[
                <>Go to {ext("https://business.google.com", "business.google.com")} and sign in with the Google account that manages your business.</>,
                <>Choose your business, then <b>Edit profile</b>.</>,
                <>Open <b>Booking</b> (on some profiles it’s under <b>Contact</b> › <b>Appointment links</b>).</>,
                <>Add a link, paste your booking link, and <b>Save</b>. Google can take a few days to show it.</>,
              ]}
            />
            <Tick which="google" done={props.listings.google} label="I’ve added the booking link on Google" canManage={props.canManage} save={props.setDone} />
          </div>

          <div className="space-y-2 border-t border-line-soft pt-4">
            <p className="text-sm font-semibold">2. Your Google review link</p>
            <Steps
              items={[
                <>On {ext("https://business.google.com", "business.google.com")}, choose your business and click <b>Ask for reviews</b> (or <b>Get more reviews</b>).</>,
                <>Copy the link Google shows (it looks like g.page/r/…/review) and paste it here.</>,
              ]}
            />
            <form onSubmit={keepTyped(saveReview)} className="flex flex-wrap items-end gap-2">
              <label className="min-w-0 flex-1">
                <span className="sr-only">Google review link</span>
                <input name="review_url" type="url" defaultValue={props.reviewUrl ?? ""} placeholder="https://g.page/r/…/review" className="input" disabled={!props.canManage} />
              </label>
              <button className="btn-ghost px-3 py-2 text-sm" disabled={!props.canManage || saving}>{saving ? "Saving…" : "Save"}</button>
            </form>
            {review.message && <p className={`text-xs ${review.ok ? "text-accent" : "text-red-700"}`}>{review.message}</p>}
            <p className="text-xs text-muted">Review requests (by email or WhatsApp) send clients here. {props.reviewUrl ? (looksLikeGoogleReviewLink(props.reviewUrl) ? "Saved." : "Saved — it isn’t a Google link, which is fine if you collect reviews somewhere else.") : "Not set yet."}</p>
          </div>
        </div>
      </div>

      <div id="instagram" className="card scroll-mt-24 p-4">
        <div className="flex items-start gap-3">
          <span className={ICON}><Camera className="h-4 w-4" /></span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold">Instagram &amp; Facebook</p>
              <span className={`${BADGE} ${socialDone ? DONE : TODO}`}>{DOT}{socialDone ? "Done" : props.listings.instagram || props.listings.facebook ? "Half done" : "To do"}</span>
            </div>
            <p className="mt-0.5 text-[13px] text-muted">Let people book from your profile and your page. Messages in your inbox are coming later.</p>
          </div>
        </div>

        <div className="mt-4 space-y-4 rounded-md border border-line-soft bg-ground p-4">
          {props.bookingUrl ? <CopyLink url={props.bookingUrl} /> : noLink}
          <div className="space-y-2">
            <p className="text-sm font-semibold">Instagram</p>
            <Steps
              items={[
                <>In the Instagram app, go to your profile and tap <b>Edit profile</b>.</>,
                <>Tap <b>Links</b> › <b>Add external link</b>, paste your booking link, title it “Book now”, and tap <b>Done</b>.</>,
                <>Business account? Also tap <b>Action buttons</b> (or <b>Contact options</b>) › <b>Book now</b>, and paste the same link.</>,
              ]}
            />
            <Tick which="instagram" done={props.listings.instagram} label="I’ve added it on Instagram" canManage={props.canManage} save={props.setDone} />
          </div>
          <div className="space-y-2 border-t border-line-soft pt-4">
            <p className="text-sm font-semibold">Facebook page</p>
            <Steps
              items={[
                <>Open your page on {ext("https://www.facebook.com", "facebook.com")} (switch into it if you use the new Pages experience).</>,
                <>Click <b>+ Add action button</b> under the cover photo (or <b>Edit</b> on the current button).</>,
                <>Choose <b>Book now</b> › <b>Link to website</b>, paste your booking link, and <b>Save</b>.</>,
              ]}
            />
            <Tick which="facebook" done={props.listings.facebook} label="I’ve added it on Facebook" canManage={props.canManage} save={props.setDone} />
          </div>
          <p className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-4 text-xs text-muted">
            <span className={`${BADGE} ${TODO}`}>{DOT}Coming</span> Instagram and Facebook messages in your inbox.
          </p>
        </div>
      </div>
    </>
  );
}
