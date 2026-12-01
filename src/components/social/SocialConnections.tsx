"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Share2 } from "lucide-react";
import { SOCIAL_PROVIDERS, type SocialProvider } from "@/integrations/social/types";
import type { SocialAccount } from "@/server/social";
import { BADGE, DOT, NETWORKS, NetworkMark, TONE } from "./networks";

const NOTE = { ok: "rounded-md bg-accent-tint px-3 py-2 text-[13px] text-accent", bad: "rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800", warn: "rounded-md bg-amber-50 px-3 py-2 text-[13px] text-amber-900" };

function message(raw: string | undefined): { tone: keyof typeof NOTE; text: string } | null {
  if (!raw) return null;
  const [p, msg, ...rest] = raw.split(":");
  const n = NETWORKS[p as SocialProvider]?.name ?? "That account";
  if (msg === "connected") return { tone: "ok", text: `${n} is connected${Number(rest[0]) > 1 ? ` (${rest[0]} accounts)` : ""}. You can post to it from Social now.` };
  if (msg === "cancelled") return { tone: "warn", text: `${n} wasn’t connected — you can try again any time.` };
  if (msg === "not_allowed") return { tone: "warn", text: "Only owners and admins can connect accounts." };
  if (msg === "not_configured") return { tone: "warn", text: `${n} isn’t switched on for this app yet.` };
  if (msg === "none")
    return { tone: "warn", text: p === "google" ? "That Google account doesn’t manage a Business Profile. Sign in with the account that does." : p === "facebook" ? "No Facebook Pages came through — tick your Page on Facebook’s screen." : `${n} didn’t give us an account to post to.` };
  return { tone: "bad", text: `${n} couldn’t be connected${rest.length ? `: ${rest.join(":")}` : ". Try again."}` };
}

function GoogleExtras({ a, reviewUrlInUse, hasBooking, addBook, takeReviewLink }: { a: SocialAccount; reviewUrlInUse: boolean; hasBooking: boolean; addBook: () => Promise<{ ok: boolean; error?: string }>; takeReviewLink: () => Promise<{ ok: boolean; error?: string }> }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, okText: string) => start(async () => {
    const r = await fn();
    setMsg(r.ok ? { ok: true, text: okText } : { ok: false, text: r.error ?? "Couldn’t do that" });
  });
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {hasBooking && (
        <button type="button" disabled={pending} className="btn-ghost px-2.5 py-1 text-xs" onClick={() => run(addBook, "Done — Google shows the Book button within a day or so.")}>
          {a.meta.bookingLinkSet ? "Book button added ✓" : "Add Book button"}
        </button>
      )}
      {a.meta.reviewUrl && (
        <button type="button" disabled={pending || reviewUrlInUse} className="btn-ghost px-2.5 py-1 text-xs" onClick={() => run(takeReviewLink, "Review requests will send clients to your Google reviews.")}>
          {reviewUrlInUse ? "Review link in use ✓" : "Use for review requests"}
        </button>
      )}
      {msg && <span className={`text-xs ${msg.ok ? "text-accent" : "text-red-700"}`}>{msg.text}</span>}
    </div>
  );
}

/**
 * Social accounts in Settings › Integrations: sign in once per network, then post and see stats
 * on the Social page. Google also gets the Book button and its review link.
 */
export function SocialConnections(props: {
  businessId: string;
  accounts: SocialAccount[];
  configured: Record<SocialProvider, boolean>;
  canManage: boolean;
  msg?: string;
  reviewUrl: string | null;
  hasBooking: boolean;
  disconnect: (id: string) => Promise<void>;
  addBook: (id: string) => Promise<{ ok: boolean; error?: string }>;
  takeReviewLink: (id: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const note = message(props.msg);
  const connected = props.accounts.length;
  return (
    <div id="social" className="card scroll-mt-24 p-4">
      <div className="flex flex-wrap items-start gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-ground text-muted"><Share2 className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold">Social accounts</p>
            <span className={`${BADGE} ${connected ? TONE.ok : TONE.off}`}>{DOT}{connected ? `${connected} connected` : "Not connected"}</span>
          </div>
          <p className="mt-0.5 text-[13px] text-muted">Connect your accounts once, then post to all of them and see how they’re doing from one place.</p>
        </div>
        {connected > 0 && <Link href={`/b/${props.businessId}/social`} className="btn-ghost px-3 py-1.5 text-sm">Open Social</Link>}
      </div>
      {note && <p className={`mt-3 ${NOTE[note.tone]}`}>{note.text}</p>}
      <ul className="mt-3 divide-y divide-line-soft">
        {SOCIAL_PROVIDERS.map((p) => {
          const mine = props.accounts.filter((a) => a.provider === p);
          const n = NETWORKS[p];
          return (
            <li key={p} className="py-3">
              <div className="flex flex-wrap items-center gap-3">
                <NetworkMark provider={p} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{n.name}</p>
                  <p className="text-xs text-muted">{n.what}</p>
                </div>
                {!props.configured[p] ? (
                  <span className={`${BADGE} ${TONE.off}`}>{DOT}Coming soon</span>
                ) : props.canManage ? (
                  <a className={`${mine.length ? "btn-ghost" : "btn-primary"} px-3 py-1.5 text-xs`} href={`/api/integrations/social/${p}/start?business=${props.businessId}`}>
                    {mine.length ? (mine.some((a) => !a.ok) ? "Connect again" : "Add another") : "Connect"}
                  </a>
                ) : null}
              </div>
              {mine.length > 0 && (
                <ul className="ml-11 mt-2 space-y-2">
                  {mine.map((a) => (
                    <li key={a.id} className="rounded-md border border-line-soft bg-ground px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <NetworkMark provider={p} picture={a.pictureUrl} size={24} />
                        <span className="min-w-0 flex-1">
                          <span className="font-medium">{a.name}</span>
                          {a.handle && <span className="ml-1.5 text-xs text-muted">@{a.handle}</span>}
                          {a.meta.kind === "person" && <span className="ml-1.5 text-xs text-muted">(your profile)</span>}
                        </span>
                        <span className={`${BADGE} ${!a.ok ? TONE.bad : a.expiresSoon ? TONE.warn : TONE.ok}`}>{DOT}{!a.ok ? "Needs connecting again" : a.expiresSoon ? "Sign-in ends soon" : "Connected"}</span>
                        {a.url && <a href={a.url} target="_blank" rel="noreferrer" className="text-xs text-accent hover:underline">View</a>}
                        {props.canManage && (
                          <form action={props.disconnect.bind(null, a.id)}>
                            <button className="btn-ghost px-2.5 py-1 text-xs">Disconnect</button>
                          </form>
                        )}
                      </div>
                      {a.error && <p className="mt-1 text-xs text-red-700">{a.error}</p>}
                      {p === "google" && a.ok && props.canManage && (
                        <GoogleExtras a={a} reviewUrlInUse={!!a.meta.reviewUrl && a.meta.reviewUrl === props.reviewUrl} hasBooking={props.hasBooking} addBook={props.addBook.bind(null, a.id)} takeReviewLink={props.takeReviewLink.bind(null, a.id)} />
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
