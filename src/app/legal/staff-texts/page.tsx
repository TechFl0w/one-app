import Link from "next/link";
import { company } from "@/legal/company";
import { H1, H2, List, P } from "@/legal/Prose";
import {
  confirmText,
  helpText,
  reminderConfirmedText,
  reminderConsentLabel,
  reminderOptInText,
  reminderText,
  SAMPLE_SHOP,
  signupConsentText,
  STAFF_TEXT_TOPICS,
  staffText,
} from "@/engine/staffTexts";

export const metadata = { title: "Text messages — Tailor Waves" };

/** One text bubble in the example conversation. */
function Bubble({ from, children }: { from: "shop" | "person"; children: string }) {
  return (
    <div className={`flex ${from === "person" ? "justify-end" : "justify-start"}`}>
      <p className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-[14px] leading-snug ${from === "person" ? "bg-accent text-on-accent" : "border border-line bg-card"}`}>{children}</p>
    </div>
  );
}

/** The links that sit right under every text consent box (as on the real forms). */
function LegalLinks({ optional }: { optional?: boolean }) {
  return (
    <p className="mt-1.5 pl-6 text-[12px]">
      {optional ? "Optional. " : ""}
      <Link href="/legal/terms#text-messages" className="underline">
        Terms of Service
      </Link>
      {" · "}
      <Link href="/legal/privacy#text-messages" className="underline">
        Privacy Policy
      </Link>
    </p>
  );
}

/**
 * Public page on how people agree to texts from a business that uses Tailor Waves: the opt-in
 * proof for Twilio's toll-free verification. The forms and texts shown are the ones the app uses
 * (src/engine/staffTexts.ts, /texts/<token>, the booking form), so this page can't drift from them.
 */
export default function StaffTextsPage() {
  const c = company();
  const shop = SAMPLE_SHOP;
  return (
    <>
      <H1>Text messages</H1>
      <P>
        Businesses that use Tailor Waves can send two kinds of texts: work texts to their own employees ({STAFF_TEXT_TOPICS}), and appointment reminders to their own customers. Every text
        starts with the business’s name. Nobody gets a text until they have signed up themselves on a web form, and no marketing texts are sent. The examples below use a made-up business,{" "}
        {shop}.
      </P>

      <H2 id="staff">Work texts: how an employee signs up</H2>
      <List
        items={[
          "Each business gets its own sign-up page for its team, with the business’s name on it. The business shares the link (or a printed QR code) with the people who work there.",
          "The employee opens the page, types their own name and mobile number, and ticks the consent box. The box is never ticked for them, and the page says signing up is up to them.",
          "Right after they sign up, they get one confirmation text. That is the first text they ever get. Work texts follow only after it.",
          "A business can’t type in someone’s number and text them. Only the person can sign themselves up, and we keep a record of when they agreed and the exact words they agreed to.",
          "They can reply STOP at any time to stop all texts from that business, START to sign back up, and HELP for help.",
        ]}
      />
      <P>
        <Link href="/texts/demo" className="underline">
          Open the example sign-up page
        </Link>{" "}
        (the same form every business gets; on the example nothing is saved or sent). This is what it shows:
      </P>
      <div className="not-prose mx-auto max-w-md rounded-xl border border-line bg-ground p-4" aria-label="Example staff sign-up form">
        <div className="rounded-lg border border-line bg-card p-4 text-[14px]">
          <p className="font-semibold">{shop}</p>
          <p className="mt-1 text-[15px] font-semibold">Get work texts from {shop}</p>
          <p className="mt-1 text-[13px] text-muted">
            Sign up to get text messages from {shop} about {STAFF_TEXT_TOPICS}. The texts are sent through Tailor Waves, the app {shop} uses to run the business. Signing up is up to you.
          </p>
          <p className="mt-3 text-[12px] text-muted">Your name</p>
          <p className="rounded border border-line px-2 py-1">Sam Lee</p>
          <p className="mt-2 text-[12px] text-muted">Your mobile number</p>
          <p className="rounded border border-line px-2 py-1">(204) 555-0101</p>
          <div className="mt-3 rounded border border-line p-2.5 text-[13px] leading-snug">
            <label className="flex items-start gap-2">
              <input type="checkbox" readOnly checked={false} className="mt-0.5 h-4 w-4 shrink-0" aria-label="Example: consent box, unticked until the person ticks it" />
              <span>{signupConsentText(shop)}</span>
            </label>
            <LegalLinks />
          </div>
          <p className="mt-3 rounded bg-accent py-1.5 text-center text-[13px] font-medium text-on-accent">Sign up for texts</p>
        </div>
      </div>

      <H2>Work texts: what the employee gets</H2>
      <div className="not-prose mx-auto max-w-md space-y-2 rounded-xl border border-line bg-ground p-4" aria-label="Example text conversation with an employee">
        <Bubble from="shop">{confirmText(shop)}</Bubble>
        <Bubble from="shop">{staffText(shop, "The clinic opens at 10 tomorrow.")}</Bubble>
        <Bubble from="shop">{staffText(shop, "The front desk is short today. Can anyone cover 1 to 5?")}</Bubble>
        <Bubble from="person">HELP</Bubble>
        <Bubble from="shop">{helpText(c.supportEmail)}</Bubble>
      </div>

      <H2 id="reminders">Appointment reminders: how a customer signs up</H2>
      <List
        items={[
          "When a customer books on the business’s online booking page, or sends a message through its website contact form, the form has a separate, optional box for reminder texts. It is not ticked until they tick it themselves, and the form works without it.",
          "It is separate from any email box, so customers choose texts on their own.",
          "Customers who tick it get one confirmation text right away, then one reminder before each appointment they book. They can reply STOP at any time, START to sign back up, and HELP for help.",
        ]}
      />
      <div className="not-prose mx-auto max-w-md space-y-3 rounded-xl border border-line bg-ground p-4" aria-label="Example booking form and reminder texts">
        <div className="rounded-lg border border-line bg-card p-3 text-[14px]">
          <p className="text-[12px] font-medium text-muted">Booking form at {shop}</p>
          <p className="mt-1">Mobile: (204) 555-0101</p>
          <label className="mt-2 flex items-start gap-2 text-[13px] leading-snug">
            <input type="checkbox" readOnly checked={false} className="mt-0.5 h-4 w-4 shrink-0" aria-label="Example: reminder texts box, unticked until the customer ticks it" />
            <span>{reminderConsentLabel(shop)}</span>
          </label>
          <LegalLinks optional />
        </div>
        <Bubble from="shop">{reminderOptInText(shop)}</Bubble>
        <Bubble from="shop">{reminderText(shop, "tomorrow at 2:30 PM")}</Bubble>
        <Bubble from="person">C</Bubble>
        <Bubble from="shop">{reminderConfirmedText(shop)}</Bubble>
      </div>

      <H2>Details</H2>
      <List
        items={[
          `Program: Tailor Waves staff texts and appointment reminders, sent on behalf of each business. Run by ${c.entity}.`,
          "How often: message frequency varies. Work texts come when the business has something to tell its team, usually a few a week; reminders once before each appointment.",
          "Message and data rates may apply.",
          `Help: reply HELP to any text, or email ${c.supportEmail}.`,
          "Stop: reply STOP to any text to stop texts from that business at any time. Reply START to sign back up.",
          "Carriers are not liable for delayed or undelivered messages.",
          "Mobile numbers, text messaging opt-in data and consent are never sold or shared with any third parties for marketing or promotional purposes.",
        ]}
      />
      <P>
        Full terms: our <Link href="/legal/terms#text-messages" className="underline">Terms of Service</Link> and <Link href="/legal/privacy#text-messages" className="underline">Privacy Policy</Link>.
      </P>
    </>
  );
}
