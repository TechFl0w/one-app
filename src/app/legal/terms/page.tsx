import Link from "next/link";
import { company } from "@/legal/company";
import { H1, H2, List, P } from "@/legal/Prose";
import { TRIAL_DAYS } from "@/billing/plans";

export const metadata = { title: "Terms of service — Tailor Waves" };

export default function TermsPage() {
  const c = company();
  return (
    <>
      <H1>Terms of service</H1>
      <P>
        These terms are an agreement between you (the business using Tailor Waves, and the person signing up for it) and {c.name} (“we”, “us”). By creating an account or using Tailor Waves you
        accept them. If you sign up for a business, you confirm you’re allowed to agree for it. Tailor Waves is for businesses: you use it for your work, not as a consumer.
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
        Everything you and your customers put into Tailor Waves is yours. You give us permission to store and process it only to run Tailor Waves for you, as described in our{" "}
        <Link className="underline" href="/legal/privacy">privacy policy</Link> and the <Link className="underline" href="/legal/dpa">data processing terms</Link>, which form part of these terms. You
        can download all of it at any time (Settings › Data › Download everything) and delete your business whenever you like.
      </P>

      <H2>4. Your customers</H2>
      <P>
        When you use Tailor Waves for your customers (bookings, messages, invoices, your website), you decide what data is collected and why; we handle it on your behalf. You’re responsible for having
        the right to collect and use it, for telling your customers how you use it, and for getting consent where the law needs it — for example before sending marketing messages, and for ad
        tracking on your website.
      </P>

      <H2>5. Using Tailor Waves fairly</H2>
      <P>You agree not to:</P>
      <List
        items={[
          "break the law, or help anyone else do so, including laws on spam, privacy and consumer protection;",
          "send messages people didn’t ask for, or use WhatsApp, texts or email against those services’ own rules;",
          "upload malware, or try to get into data or accounts that aren’t yours, or test our security without following our security policy;",
          "overload Tailor Waves, get around its limits, or copy, resell or reverse-engineer it.",
        ]}
      />

      <H2>6. The AI assistant</H2>
      <P>
        The assistant, and the assistant that answers your customers if you turn it on, can make mistakes. Check what they build and say before relying on it. Actions that are risky — deleting
        data, refunds, price changes, bulk messages, changing automations — ask for your confirmation first, and you’re responsible for what you confirm and for what the assistant tells your
        customers on your behalf.
      </P>

      <H2>7. Payments from your customers and other services</H2>
      <P>
        Payments from your customers go through your own Stripe account, under Stripe’s terms; we aren’t a party to those payments. WhatsApp, texts, Google Calendar, Mailchimp and similar
        connections are provided by those companies under their own terms. We’re not responsible for their services.
      </P>

      <H2>8. Availability and changes</H2>
      <P>
        We work to keep Tailor Waves running and your data safe, but we can’t promise it will always be available or free of errors. We may improve or change features; if we remove something you rely
        on, or change these terms in a way that matters, we’ll tell you at least 30 days ahead.
      </P>

      <H2>9. Suspension and ending</H2>
      <P>
        You can stop using Tailor Waves and delete your business at any time. We may suspend or close an account that breaks these terms or puts others at risk; where we can, we’ll tell you first and
        give you a chance to export your data.
      </P>

      <H2>10. No warranties</H2>
      <P>
        Tailor Waves, the assistant and everything they produce are provided “as is” and “as available”. To the fullest extent the law allows, we give no warranties or conditions, express or
        implied, including that Tailor Waves will be fit for a particular purpose, uninterrupted, error-free or that it will keep data without loss. Keep your own copies of what matters to you
        (Settings › Data › Download everything).
      </P>

      <H2>11. Limits on our liability</H2>
      <List
        items={[
          "We are not liable for indirect, incidental, special, consequential or punitive losses, or for lost profits, revenue, business, goodwill or data, however caused and even if we were told they were possible.",
          "We are not liable for what you or your staff confirm, what the assistant builds or says, or for the services of Stripe, Twilio, Meta, Google, Mailchimp or anyone else you connect.",
          "Our total liability for all claims together is limited to the fees you paid us in the 3 months before the event that gave rise to the first claim, or CA$100 if that’s more.",
          "Any claim must be brought within one year of the event that gave rise to it.",
          "These limits apply whatever the legal basis of the claim (contract, negligence or otherwise) and even if a remedy fails of its essential purpose. They don’t limit liability that the law doesn’t allow to be limited.",
        ]}
      />

      <H2>12. Your responsibility to us</H2>
      <P>
        You will cover us (including our costs and reasonable legal fees) against claims by others — including your customers and staff — arising from your data, your use of Tailor Waves, what you
        send through it, or your breach of these terms or the law.
      </P>

      <H2>13. The law that applies</H2>
      <P>
        These terms are governed by the laws of {c.jurisdiction}, without regard to conflict-of-law rules. Any dispute goes exclusively to {c.courts}, and you agree to bring claims only
        individually, not as part of a class or representative action, to the extent the law allows.
      </P>

      <H2 id="text-messages">14. Text messages (SMS)</H2>
      <P>
        Tailor Waves sends text messages on behalf of the businesses that use it. These terms for text messages also apply to the people who get them.
      </P>
      <List
        items={[
          "The program: Tailor Waves staff texts and appointment reminders. A business sends work texts to its own employees (shift and schedule changes, closures, work instructions and team updates) and appointment reminders to its own customers. Every text starts with the business’s name. No marketing texts are sent.",
          "Who gets texts: only people who signed up themselves, employees on their workplace’s sign-up page and customers by ticking the text box when they book or contact the business online. Signing up is optional and is not a condition of any purchase or booking.",
          "How often: message frequency varies. Work texts come when the business has something to tell its team; reminders come once before each appointment.",
          "Cost: message and data rates may apply.",
          `Help: reply HELP to any text, or email ${c.supportEmail}.`,
          "Stopping: reply STOP to any text to stop texts from that business at any time. You’ll get one text confirming it. Reply START to sign back up.",
          "Carriers are not liable for delayed or undelivered messages.",
          "Businesses using Tailor Waves agree to text only people who signed up this way, never to add or text a number for someone else, and to send only the kinds of texts described here.",
          "Privacy: see the text messages part of our privacy policy. Mobile numbers and consent are never shared for marketing.",
        ]}
      />

      <H2>15. Contact</H2>
      <P>
        {c.who}. Email {c.supportEmail}.
      </P>
    </>
  );
}
