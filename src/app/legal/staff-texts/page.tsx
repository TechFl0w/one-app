import Link from "next/link";
import { company } from "@/legal/company";
import { H1, H2, List, P } from "@/legal/Prose";
import { confirmText, helpText, inviteText, staffText } from "@/engine/staffTexts";

export const metadata = { title: "Staff texts — Tailor Waves" };

const EXAMPLE_SHOP = "Dauphin Valley Farms";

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
      <H1>Staff texts</H1>
      <P>
        Businesses that use Tailor Waves can send work texts to their own employees: shift and schedule changes, closures, work instructions and team updates. Every text starts with the
        employer’s business name. These texts are never used for marketing.
      </P>

      <H2>How an employee agrees</H2>
      <List
        items={[
          "The employer adds the employee’s name and mobile number in Tailor Waves (Settings › Team › Staff texts).",
          "Tailor Waves sends the employee one invitation text. It says who it’s from, what the texts are for, and how to agree or stop.",
          "Nothing else is sent unless the employee replies YES.",
          "The employee can reply STOP at any time to stop all texts from that employer, and START to turn them back on. HELP sends contact details.",
        ]}
      />

      <H2>What the employee sees</H2>
      <div className="not-prose mx-auto max-w-md space-y-2 rounded-xl border border-line bg-ground p-4" aria-label="Example text conversation">
        <Bubble from="shop">{inviteText(EXAMPLE_SHOP)}</Bubble>
        <Bubble from="person">YES</Bubble>
        <Bubble from="shop">{confirmText(EXAMPLE_SHOP)}</Bubble>
        <Bubble from="shop">{staffText(EXAMPLE_SHOP, "Harvest starts at 7 tomorrow. Meet at the north yard.")}</Bubble>
        <Bubble from="person">HELP</Bubble>
        <Bubble from="shop">{helpText(c.supportEmail)}</Bubble>
      </div>

      <H2>Details</H2>
      <List
        items={[
          "How often: when the employer has something to tell their team, usually a few texts a week.",
          "Message and data rates may apply.",
          "Texts come from Tailor Waves’ number, or from the employer’s own number if they have one.",
          "Mobile numbers and consent are used only to send that employer’s work texts. We don’t sell them or share them with anyone for marketing or promotional purposes.",
          `Questions or problems: ${c.supportEmail}.`,
        ]}
      />
      <P>
        See also our <Link href="/legal/privacy" className="underline">privacy policy</Link> and <Link href="/legal/terms" className="underline">terms</Link>.
      </P>
    </>
  );
}
