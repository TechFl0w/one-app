import Link from "next/link";
import { company } from "@/legal/company";
import { H1, H2, List, P } from "@/legal/Prose";
import { CookieSettingsButton } from "@/components/analytics/PlatformAnalytics";
import { gaMeasurementId } from "@/engine/platformAnalytics";

export const metadata = { title: "Privacy policy — Tailor Waves" };

export default function PrivacyPage() {
  const c = company();
  // Only said where this environment runs Google Analytics (components/analytics/PlatformAnalytics.tsx).
  const analytics = !!gaMeasurementId(process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID);
  return (
    <>
      <H1>Privacy policy</H1>
      <P>
        This explains what personal data {c.name} (“we”) handles in Tailor Waves, why, and your choices. It covers business owners and their staff who use Tailor Waves, and people who visit our own
        pages. If you’re a customer of a business that uses Tailor Waves, see “If you’re a customer of a business” below.
      </P>

      <H2>What we collect</H2>
      <List
        items={[
          "Account details: your name, email address and sign-in details (handled by our sign-in provider, Clerk).",
          "Your business’s data: everything you and your team put in — records, files, messages, your website, settings.",
          "Billing details: your plan and invoices. Card numbers go straight to Stripe; we never see or store them.",
          "Usage and technical data: pages and actions used, request logs, error reports (without record contents), and how much of the AI assistant you’ve used.",
          "What you send us: support emails and feedback.",
        ]}
      />

      <H2>Why we use it</H2>
      <List
        items={[
          "To run Tailor Waves for you and keep it secure (our contract with you).",
          "To bill you for your plan, and keep records that tax law requires (legal obligation).",
          "To fix problems, prevent abuse and improve Tailor Waves (our legitimate interest; never by reading your business’s records unless you ask us to help).",
          "To send you service messages — billing, security, changes to these terms. We only send you marketing if you agree, and you can stop it at any time.",
        ]}
      />

      <H2>The AI assistant</H2>
      <P>
        When you use the assistant, your message, earlier messages in that chat, your business’s setup and the records it reads to answer are sent to Anthropic, which runs the AI model. If a
        business turns on its customer assistant, a customer’s messages to that business, and the business details it needs to answer (opening hours, services, free times), are sent the same way.
        Under its commercial terms Anthropic doesn’t use this data to train its models and keeps it only for a limited time for safety monitoring. We keep the chats in Tailor Waves, so you can
        read them back, until you delete them or the business. We don’t use your data to train AI models, and the assistant never sees data from other businesses.
      </P>

      <H2>Connected social accounts (Instagram, Facebook, TikTok, YouTube)</H2>
      <P>
        A business can connect its own Instagram professional account, Facebook Page, TikTok account or YouTube channel, so it can post, answer comments and see its stats from Tailor Waves. Only
        someone who manages that account can connect it, by signing in at the platform and choosing what to allow. You can disconnect at any time.
      </P>
      <List
        items={[
          "What we receive: the account’s name, username, ID and profile picture; the posts and videos on it and their captions; comments on those posts, with the commenter’s username and what they wrote; and statistics such as views, reach, likes, followers and watch time. We also keep the access key the platform gives us.",
          "What we do with it: publish the posts and videos you ask us to, at the time you choose; show you comments and send the replies you write or approve; hide or delete comments when you ask; and show your statistics and use them, with the AI assistant, to help you plan content. We only act on an account when you or your team ask, or when you’ve scheduled it.",
          "What we never do: sell it, use it for advertising, share it with other businesses, or use it to train AI models. We don’t read your private messages, and we don’t post anything you didn’t ask for.",
          "How it’s kept: access keys are encrypted in our database’s vault and only our servers can use them. Comments and statistics are kept with your business’s data so you can search and compare them.",
          "How long: until you disconnect the account, delete the business or delete your account. Disconnecting deletes the access key and everything we copied from that account at once; backups clear within 35 days.",
        ]}
      />
      <P>
        To remove this data, see <Link className="underline" href="/legal/data-deletion">how to delete your data</Link>. YouTube connections use the YouTube API Services: by connecting a channel you also agree
        to the <a className="underline" href="https://www.youtube.com/t/terms">YouTube Terms of Service</a>, and Google’s handling is covered by the{" "}
        <a className="underline" href="https://policies.google.com/privacy">Google Privacy Policy</a>. You can also remove Tailor Waves’ access from your Google account at{" "}
        <a className="underline" href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>. Our use of information received from Google APIs follows the Google API Services
        User Data Policy, including its Limited Use requirements.
      </P>

      <H2 id="text-messages">Text messages (SMS)</H2>
      <P>
        Businesses that use Tailor Waves can text their own employees (work texts) and their own customers (appointment reminders). A person gets these texts only after they sign up themselves:
        employees on their workplace’s sign-up page, customers by ticking the text box when they book or contact the business online. See <Link className="underline" href="/legal/staff-texts">how these texts work</Link>.
      </P>
      <List
        items={[
          "What we collect: the person’s name and mobile number, and a record of their consent: when they agreed, where (the sign-up page, the booking form or the contact form) and the exact words they agreed to. We also keep the texts sent and replies such as STOP and HELP.",
          "What we use it for: only to send that business’s work texts or appointment reminders, to handle STOP and HELP, and to keep a record that the person agreed.",
          "No sharing for marketing: mobile numbers, text messaging opt-in data and consent are never sold, rented or shared with any third parties or affiliates for marketing or promotional purposes. The only companies that handle them are Twilio and the phone carriers, and only to deliver the texts.",
          "Stopping: reply STOP to any text and texts from that business stop at once. Reply HELP for help, or email " + c.supportEmail + ".",
          "How long: until the person stops texts or the business removes them, and for as long as the business exists in Tailor Waves after that, so the consent record is kept.",
        ]}
      />

      <H2 id="cookies">Cookies</H2>
      <P>
        Tailor Waves itself uses the cookies it needs to work: keeping you signed in and remembering settings like dark mode. We don’t use advertising cookies.
        {analytics && (
          <>
            {" "}
            On our own pages (tailorwaves.com and the app, not a business’s website or booking page) we use Google Analytics to count visits and see which pages are used. It sets its cookies
            only if you accept; until then Google only gets a count of the visit, without cookies. We never send Google your name, email, your business or anything in your records: page
            addresses are sent with ids taken out. You can change your choice at any time with <CookieSettingsButton />.
          </>
        )}
      </P>
      <P>
        A business’s own website on Tailor Waves
        loads ad-tracking pixels (Meta, Google, TikTok) only if the business turned them on <em>and</em> the visitor accepts; visitors can change their mind with the “Cookie settings” link at the
        bottom of the site.
      </P>

      <H2>Who we share it with</H2>
      <P>
        Only with the companies that help us run Tailor Waves (our <Link className="underline" href="/legal/subprocessors">sub-processors</Link>), under contracts that require them to protect it, and
        when the law requires us to. We don’t sell personal data. All of the above excludes text messaging originator opt-in data and consent: this information is never shared with any third parties for marketing.
      </P>

      <H2>Where it’s kept</H2>
      <P>
        We’re based in Canada. Our providers store and process data in Canada and in other countries, mainly the United States, where it may be accessible to courts and authorities under local
        law. We choose providers that protect it to a standard comparable to Canadian law, under contract. For people in the EU or UK, transfers rely on the standard contractual clauses (or the UK
        equivalent) or the EU–US Data Privacy Framework.
      </P>

      <H2>How long we keep it</H2>
      <List
        items={[
          "Your business’s data: for as long as the business exists in Tailor Waves. When you delete it, it’s removed at once from the live system and disappears from our backups within 35 days.",
          "Your account: until you delete it (Settings › Your account › Delete my account).",
          "Connected social accounts: until you disconnect them (see above).",
          "Request logs and error reports: about 30 days.",
          "Billing records: as long as tax law requires (usually 6–7 years).",
        ]}
      />

      <H2>How we protect it</H2>
      <P>
        Each business’s data is kept apart by the database itself and checked by automated tests on every change; everything is encrypted in transit and at rest. More on our{" "}
        <Link className="underline" href="/legal/security">security page</Link>.
      </P>

      <H2>Your rights</H2>
      <P>
        Depending on where you live (for example under PIPEDA and British Columbia’s PIPA in Canada, US state privacy laws, or the GDPR in the EU and UK), you can ask to see, correct, export or delete your personal data, object to some uses, or
        withdraw consent. Most of this you can do yourself in Tailor Waves (see <Link className="underline" href="/legal/data-deletion">how to delete your data</Link>). Otherwise email {c.privacyEmail}; we’ll answer within 30 days. You can also complain to a privacy regulator, such as the Office of the Information and Privacy Commissioner for British Columbia.
      </P>

      <H2>If you’re a customer of a business</H2>
      <P>
        Businesses use Tailor Waves to manage their bookings, customers and messages. For that data the business decides what’s collected and why, and we handle it on its behalf. Please contact the
        business first about your data; if you can’t reach them, email {c.privacyEmail} and we’ll help.
      </P>

      <H2>Children</H2>
      <P>Tailor Waves is for businesses and isn’t meant for anyone under 16.</P>

      <H2>Changes and contact</H2>
      <P>
        We’ll post changes here and tell account holders about important ones. Questions: {c.privacyEmail} · {c.who}.
      </P>
    </>
  );
}
