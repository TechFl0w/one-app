"use client";

import { keepTyped } from "@/lib/keepTyped";
import { useActionState } from "react";
import { track, utmFromLocation } from "./visit";
import { Send } from "lucide-react";
import { useHumanCheck } from "./useHumanCheck";

type State = { ok?: boolean; message?: string };

/** The website's contact form; a message becomes a lead or client in the owner's app. */
export function ContactForm({ action, optIn, textConsent, pageId, services }: { action: (prev: State, form: FormData) => Promise<State>; /** Offer "Send me news and offers" (the contact table has a marketing tick box). */ optIn?: string; /** The optional text box (the business can text): the same words as on the booking form. */ textConsent?: string | null; /** The landing page it's on, so the lead shows where it came from. */ pageId?: string; /** The business's services: the visitor can say which one it's about (it shows on the enquiry). */ services?: string[] }) {
  // Cloudflare's "sent by a person" check (on when the page turns it on; invisible for most visitors).
  const human = useHumanCheck("contact");
  // The landing page and the ad or post's tags (from the address) go along with the message.
  const [state, submit, pending] = useActionState(async (prev: State, form: FormData) => {
    if (human.on) form.set("human", await human.token());
    if (pageId) form.set("page", pageId);
    for (const [k, v] of Object.entries(utmFromLocation())) if (v) form.set(k, v);
    const r = await action(prev, form);
    if (r.ok) track("lead"); // the site's ad pixels count a lead
    return r;
  }, {});
  if (state.ok) return <p className="card max-w-xl p-5 text-[15px] font-medium text-accent">{state.message}</p>;
  return (
    <form onSubmit={keepTyped(submit)} onFocus={human.warm} className="card grid max-w-xl gap-4 p-5 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className="label" htmlFor="c-name">Name</label>
        <input id="c-name" name="name" className="input" required maxLength={100} autoComplete="name" />
      </div>
      <div>
        <label className="label" htmlFor="c-email">Email</label>
        <input id="c-email" name="email" type="email" className="input" autoComplete="email" />
      </div>
      <div>
        <label className="label" htmlFor="c-phone">Phone</label>
        <input id="c-phone" name="phone" type="tel" className="input" autoComplete="tel" />
      </div>
      {!!services?.length && (
        <div className="sm:col-span-2">
          <label className="label" htmlFor="c-service">What is it about?</label>
          <select id="c-service" name="service" className="input" defaultValue="">
            <option value="">Something else</option>
            {services.slice(0, 60).map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
      )}
      <div className="sm:col-span-2">
        <label className="label" htmlFor="c-msg">How can we help?</label>
        <textarea id="c-msg" name="message" className="input" rows={4} maxLength={2000} />
      </div>
      {textConsent && (
        <div className="text-sm sm:col-span-2">
          <label className="flex cursor-pointer items-start gap-2">
            <input type="checkbox" name="text_reminders" value="true" className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[var(--accent)]" />
            <span>{textConsent}</span>
          </label>
          {/* Carrier rules: the Terms and Privacy links sit right by the text box. */}
          <p className="mt-1 pl-6 text-[12px] opacity-70">
            Optional.{" "}
            <a href="/legal/terms#text-messages" target="_blank" rel="noopener" className="underline">Terms of Service</a>
            {" · "}
            <a href="/legal/privacy#text-messages" target="_blank" rel="noopener" className="underline">Privacy Policy</a>
          </p>
        </div>
      )}
      {optIn && (
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="opt_in" value="true" className="mt-0.5 h-4 w-4 accent-[var(--accent)]" />
          {optIn}
        </label>
      )}
      <input name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
      {human.slot && <div className="sm:col-span-2">{human.slot}</div>}
      {state.message && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800 sm:col-span-2" role="alert">{state.message}</p>}
      <button className="btn-primary sm:col-span-2 sm:justify-self-start" disabled={pending}><Send className="h-4 w-4" /> {pending ? "Sending…" : "Send"}</button>
    </form>
  );
}
