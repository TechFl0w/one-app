import Link from "next/link";
import { company } from "@/legal/company";
import { H1, H2, List, P } from "@/legal/Prose";

export const metadata = { title: "Data processing terms — Tailor Waves" };

export default function DpaPage() {
  const c = company();
  return (
    <>
      <H1>Data processing terms</H1>
      <P>
        These terms are part of the <Link className="underline" href="/legal/terms">terms of service</Link>. They apply to personal data about your customers, staff and contacts that you put into
        Tailor Waves (“your data”). For your data you are the controller and {c.name} is your processor.
      </P>

      <H2>1. What we do with your data</H2>
      <P>
        We process your data only to provide Tailor Waves to you — storing it, showing it, running your automations, sending the messages you set up, and the other features you use — and on your
        documented instructions, which are these terms and how you use and set up Tailor Waves. If we think an instruction breaks the law, we’ll tell you.
      </P>

      <H2>2. People who can see it</H2>
      <P>
        Only our staff who need to, to run and support Tailor Waves, and only under a duty of confidentiality. We look at a business’s records only when the business asks us to, or when it’s needed
        to keep Tailor Waves secure or to meet a legal obligation.
      </P>

      <H2>3. Security</H2>
      <List
        items={[
          "Each business’s data is separated by the database’s own row-level security, and automated tests check that separation on every change.",
          "Encryption in transit (TLS) and at rest.",
          "Sign-in through Clerk, with two-step verification available to every user and required for our administrators.",
          "Code the AI writes for a business runs only in an isolated sandbox, without our keys or direct database access.",
          "Point-in-time recovery and nightly encrypted backups kept outside our database provider; restores are practised.",
          "Rate limits, logging and monitoring; independent security testing before launch and regularly after.",
        ]}
      />

      <H2>4. Sub-processors</H2>
      <P>
        You authorise the sub-processors on our <Link className="underline" href="/legal/subprocessors">list</Link>. We bind each to data protection terms at least as strict as these and stay
        responsible for them. We’ll announce new sub-processors at least 30 days before they start; if you object on reasonable grounds and we can’t find a solution, you can end your plan and get a
        refund for the unused part.
      </P>

      <H2>5. Helping you</H2>
      <P>
        Tailor Waves gives you the tools to answer your customers’ requests yourself: find, correct, export and delete their records. If you need more help with a request, a data protection impact
        assessment or a regulator, we’ll provide it as far as we reasonably can.
      </P>

      <H2>6. Breaches</H2>
      <P>
        If we become aware of a breach affecting your data, we’ll tell you without undue delay — aiming for within 48 hours — with what we know, what we’re doing, and what you may need to tell
        your customers or regulator.
      </P>

      <H2>7. When it ends</H2>
      <P>
        You can export all your data at any time. When you delete your business, or your account is closed, we delete your data from the live system at once and it disappears from backups within
        35 days, unless the law requires us to keep part of it.
      </P>

      <H2>8. Checking on us</H2>
      <P>
        We’ll give you the information you reasonably need to show these terms are met, such as summaries of our security testing. Audits beyond that can be agreed on reasonable notice and at your
        cost.
      </P>

      <H2>9. Transfers</H2>
      <P>
        We’re based in Canada and your data may be processed in Canada, the United States and the other countries on the sub-processor list. We protect it there to a standard comparable to
        Canadian law, under written contracts with our sub-processors. If you’re in the EU or UK, the standard contractual clauses (or the UK addendum) apply between us where your data goes to
        a country without an adequacy decision, alongside the EU–US Data Privacy Framework where a sub-processor is certified.
      </P>

      <H2>10. Liability</H2>
      <P>These terms are part of our terms of service; the limits on liability there apply to everything under these terms too, to the extent the law allows.</P>

      <H2>Contact</H2>
      <P>{c.privacyEmail}</P>
    </>
  );
}
