"use client";

import { useState, useTransition } from "react";
import { useHumanCheck } from "@/components/site/useHumanCheck";

type Result = { ok: true; already: boolean; demo?: boolean } | { ok: false; error: string };

/**
 * The staff sign-up form: name, mobile number and the consent box (never ticked until the person
 * ticks it). The Terms and Privacy links sit right under the box, as the carriers ask.
 */
export function StaffSignupForm({ shop, consent, confirmation, submit }: { shop: string; consent: string; confirmation: string; submit: (input: { name: string; phone: string; agreed: boolean; human?: string }) => Promise<Result> }) {
  const [pending, start] = useTransition();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Result | null>(null);
  // Cloudflare's "sent by a person" check (on when the page turns it on; invisible for most people).
  const human = useHumanCheck("staff_signup");

  if (done?.ok) {
    return (
      <div className="mt-5 space-y-3" role="status">
        <p className="text-sm font-medium">{done.demo ? "This is the example page, so nothing was saved or sent." : done.already ? `You’re already signed up for texts from ${shop}.` : `You’re signed up. ${shop} just sent a text to confirm.`}</p>
        <div className="rounded-xl border border-line bg-ground p-3">
          <p className="mb-1.5 text-[12px] text-muted">{done.demo ? "The text a person gets right after signing up:" : "The text you’ll get:"}</p>
          <p className="max-w-[90%] rounded-2xl border border-line bg-card px-3.5 py-2 text-[14px] leading-snug">{confirmation}</p>
        </div>
        <p className="text-[13px] text-muted">Reply STOP to any text to stop, and HELP for help.</p>
      </div>
    );
  }

  return (
    <form
      className="mt-5 space-y-4"
      onFocus={human.warm}
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await submit({ name, phone, agreed, ...(human.on ? { human: await human.token() } : {}) });
          if (r.ok) setDone(r);
          else setError(r.error);
        });
      }}
    >
      <div>
        <label className="label" htmlFor="signup-name">Your name</label>
        <input id="signup-name" className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
      </div>
      <div>
        <label className="label" htmlFor="signup-phone">Your mobile number</label>
        <input id="signup-phone" className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="204 555 0101" value={phone} onChange={(e) => setPhone(e.target.value)} required />
      </div>
      <div className="rounded-lg border border-line p-3">
        <label className="flex cursor-pointer items-start gap-2.5 text-[13px] leading-snug">
          <input type="checkbox" name="agree" className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[var(--accent)]" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>{consent}</span>
        </label>
        <p className="mt-2 pl-[26px] text-[12px]">
          <a href="/legal/terms#text-messages" target="_blank" rel="noopener" className="underline">Terms of Service</a>
          {" · "}
          <a href="/legal/privacy#text-messages" target="_blank" rel="noopener" className="underline">Privacy Policy</a>
        </p>
      </div>
      {human.slot}
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      <button type="submit" className="btn-primary w-full cursor-pointer px-3 py-2 text-sm disabled:cursor-not-allowed" disabled={pending}>
        {pending ? "Signing you up…" : "Sign up for texts"}
      </button>
    </form>
  );
}
