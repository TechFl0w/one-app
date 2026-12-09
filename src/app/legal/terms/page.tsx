import Link from "next/link";
import { company } from "@/legal/company";
import { H1, H2, List, P } from "@/legal/Prose";
import { TRIAL_DAYS } from "@/billing/plans";

export const metadata = { title: "Terms of service — One App" };

export default function TermsPage() {
  const c = company();
  return (
    <>
      <H1>Terms of service</H1>
      <P>
        These terms are an agreement between you (the business using One App, and the person signing up for it) and {c.name} (“we”, “us”). By creating an account or using One App you
        accept them. If you sign up for a business, you confirm you’re allowed to agree for it.
      </P>

      <H2>1. Your account</H2>
      <List
        items={[
          "Give accurate details and keep them up to date.",
          "Keep your sign-in safe. You’re responsible for what happens under your account and for the people you give access to your business.",
          "Tell us straight away if you think someone else has got into your account.",
        ]}
      />

      <H2>2. Plans, trial and payment</H2>
      <List
        items={[
          `New businesses get a free ${TRIAL_DAYS}-day trial; no card is needed.`,
          "Plans are paid monthly in advance and renew automatically until you cancel. Prices and what each plan includes are shown in Settings › Billing; taxes are added where required.",
          "You can cancel any time; your plan runs to the end of the period you’ve paid for. We don’t refund part-months unless the law requires it.",
          "If a payment fails or the plan ends, your business becomes read-only: you can still see and export everything, but not change it, and automations and messages pause. We never delete your data because a payment failed.",
          "We may change prices with at least 30 days’ notice; the change applies from your next renewal after that.",
        ]}
      />

      <H2>3. Your data</H2>
      <P>
        Everything you and your customers put into One App is yours. You give us permission to store and process it only to run One App for you, as described in our{" "}
        <Link className="underline" href="/legal/privacy">privacy policy</Link> and the <Link className="underline" href="/legal/dpa">data processing terms</Link>, which form part of these terms. You
        can download all of it at any time (Settings › Data › Download everything) and delete your business whenever you like.
      </P>

      <H2>4. Your customers</H2>
      <P>
        When you use One App for your customers (bookings, messages, invoices, your website), you decide what data is collected and why; we handle it on your behalf. You’re responsible for having
        the right to collect and use it, for telling your customers how you use it, and for getting consent where the law needs it — for example before sending marketing messages, and for ad
        tracking on your website.
      </P>

      <H2>5. Using One App fairly</H2>
      <P>You agree not to:</P>
      <List
        items={[
          "break the law, or help anyone else do so, including laws on spam, privacy and consumer protection;",
          "send messages people didn’t ask for, or use WhatsApp, texts or email against those services’ own rules;",
          "upload malware, or try to get into data or accounts that aren’t yours, or test our security without following our security policy;",
          "overload One App, get around its limits, or copy, resell or reverse-engineer it.",
        ]}
      />

      <H2>6. The AI assistant</H2>
      <P>
        The assistant can make mistakes. Check what it builds and says before relying on it. Actions that are risky — deleting data, refunds, price changes, bulk messages, changing automations — ask
        for your confirmation first, and you’re responsible for what you confirm.
      </P>

      <H2>7. Payments from your customers and other services</H2>
      <P>
        Payments from your customers go through your own Stripe account, under Stripe’s terms; we aren’t a party to those payments. WhatsApp, texts, Google Calendar, Mailchimp and similar
        connections are provided by those companies under their own terms. We’re not responsible for their services.
      </P>

      <H2>8. Availability and changes</H2>
      <P>
        We work to keep One App running and your data safe, but we can’t promise it will always be available or free of errors. We may improve or change features; if we remove something you rely
        on, or change these terms in a way that matters, we’ll tell you at least 30 days ahead.
      </P>

      <H2>9. Suspension and ending</H2>
      <P>
        You can stop using One App and delete your business at any time. We may suspend or close an account that breaks these terms or puts others at risk; where we can, we’ll tell you first and
        give you a chance to export your data.
      </P>

      <H2>10. Liability</H2>
      <P>
        One App is provided “as is” to the extent the law allows. Neither of us is liable for indirect or consequential losses, such as lost profits. Our total liability for any claim is limited
        to what you paid us in the 12 months before it. Nothing here limits liability that the law doesn’t allow to be limited.
      </P>

      <H2>11. The law that applies</H2>
      <P>These terms are governed by the laws of {c.jurisdiction}, and its courts will settle any dispute.</P>

      <H2>12. Contact</H2>
      <P>
        {c.name}, {c.address}. Email {c.supportEmail}.
      </P>
    </>
  );
}
