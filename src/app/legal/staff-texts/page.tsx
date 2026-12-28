import Link from "next/link";
import { company } from "@/legal/company";
import { H1, H2, List, P } from "@/legal/Prose";
import { confirmText, helpText, inviteText, reminderConfirmedText, reminderConsentLabel, reminderText, staffText } from "@/engine/staffTexts";

export const metadata = { title: "Text messages — Tailor Waves" };

const EXAMPLE_SHOP = "Dauphin Valley Farms";
const EXAMPLE_CLINIC = "Denman Chiro";

/** One text bubble in the example conversation. */
function Bubble({ from, children }: { from: "shop" | "person"; children: string }) {
  return (
    <div className={`flex ${from === "person" ? "justify-end" : "justify-start"}`}>
      <p className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-[14px] leading-snug ${from === "person" ? "bg-accent text-on-accent" : "border border-line bg-card"}`}>{children}</p>
    </div>
  );
}

/**
 * Public page on how a business's staff agree to work texts (also the opt-in proof for Twilio's
 * toll-free verification). The texts shown are the ones the app sends (src/engine/staffTexts.ts).
 */
export default function StaffTextsPage() {
  const c = company();
  return (
    <>
      <H1>Text messages</H1>
      <P>
        Businesses that use Tailor Waves can send two kinds of texts: work texts to their own employees (shift and schedule changes, closures, work instructions and team updates), and
        appointment reminders to their own customers. Every text starts with the business’s name. Only people who agreed get texts, and these texts are never used for marketing.
      </P>

      <H2>Staff texts: how an employee agrees</H2>
      <List
        items={[
          "The employer adds the employee’s name and mobile number in Tailor Waves (Settings › Team › Staff texts).",
          "Tailor Waves sends the employee one invitation text. It says who it’s from, what the texts are for, and how to agree or stop.",
          "Nothing else is sent unless the employee replies YES.",
          "The employee can reply STOP at any time to stop all texts from that employer, and START to turn them back on. HELP sends contact details.",
        ]}
      />

      <H2>Staff texts: what the employee sees</H2>
      <div className="not-prose mx-auto max-w-md space-y-2 rounded-xl border border-line bg-ground p-4" aria-label="Example text conversation">
        <Bubble from="shop">{inviteText(EXAMPLE_SHOP)}</Bubble>
        <Bubble from="person">YES</Bubble>
        <Bubble from="shop">{confirmText(EXAMPLE_SHOP)}</Bubble>
        <Bubble from="shop">{staffText(EXAMPLE_SHOP, "Harvest starts at 7 tomorrow. Meet at the north yard.")}</Bubble>
        <Bubble from="person">HELP</Bubble>
        <Bubble from="shop">{helpText(c.supportEmail)}</Bubble>
      </div>

      <H2>Appointment reminders: how a customer agrees</H2>
      <List
        items={[
          "When a customer books online, the booking form has a box that is not ticked until they tick it themselves:",
          "Only customers who tick it and give a mobile number get reminder texts. They can reply STOP at any time, START to turn reminders back on, and HELP for contact details.",
        ]}
      />
      <div className="not-prose mx-auto max-w-md space-y-3 rounded-xl border border-line bg-ground p-4" aria-label="Example booking form and reminder">
        <div className="rounded-lg border border-line bg-card p-3 text-[14px]">
          <p className="text-[12px] font-medium text-muted">Booking form</p>
          <p className="mt-1">Phone: (204) 555-0101</p>
          <label className="mt-2 flex items-start gap-2">
            <input type="checkbox" readOnly checked className="mt-0.5 h-4 w-4 accent-[var(--accent)]" aria-label="Example: reminder texts ticked by the customer" />
            <span>{reminderConsentLabel(EXAMPLE_CLINIC)}</span>
          </label>
        </div>
        <Bubble from="shop">{reminderText(EXAMPLE_CLINIC, "tomorrow at 2:30 PM")}</Bubble>
        <Bubble from="person">C</Bubble>
        <Bubble from="shop">{reminderConfirmedText(EXAMPLE_CLINIC)}</Bubble>
      </div>

      <H2>Details</H2>
      <List
        items={[
          "How often: staff texts when the employer has something to tell their team, usually a few a week; reminders once before each appointment.",
          "Message and data rates may apply.",
          "Texts come from Tailor Waves’ number, or from the business’s own number if it has one.",
          "Mobile numbers and consent are used only to send that business’s staff texts or appointment reminders. We don’t sell them or share them with anyone, including for marketing or promotional purposes.",
          `Questions or problems: ${c.supportEmail}.`,
        ]}
      />
      <P>
        See also our <Link href="/legal/privacy" className="underline">privacy policy</Link> and <Link href="/legal/terms" className="underline">terms</Link>.
      </P>
    </>
  );
}
