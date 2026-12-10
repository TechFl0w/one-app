import { company } from "@/legal/company";
import { H1, H2, List, P } from "@/legal/Prose";

export const metadata = { title: "Security — Tailor Waves" };

export default function SecurityPage() {
  const c = company();
  return (
    <>
      <H1>Security</H1>
      <P>Keeping every business’s data apart and safe is the first thing Tailor Waves is built around.</P>

      <H2>How we protect data</H2>
      <List
        items={[
          "Separation between businesses is enforced by the database itself (row-level security), not just by our code, and automated tests try to cross it on every change.",
          "Encryption in transit and at rest; card details stay with Stripe.",
          "Sign-in by Clerk, with two-step verification and passkeys available.",
          "Code the AI writes runs in a sandbox with no access to our keys or the database.",
          "Risky actions by the assistant — deleting, refunds, price changes, bulk messages — need a person to confirm.",
          "Rate limits on public forms, webhooks and the API; monitoring and alerts.",
          "Point-in-time recovery, plus nightly encrypted backups stored separately.",
        ]}
      />

      <H2>Reporting a vulnerability</H2>
      <P>
        If you think you’ve found a security problem, email <b>{c.securityEmail}</b> with what you found and how to reproduce it. We’ll reply within 3 working days and keep you updated until it’s
        fixed.
      </P>
      <P>While you look into it, please:</P>
      <List
        items={[
          "use only your own accounts and businesses — never access, change or delete other people’s data;",
          "stop and tell us as soon as you see data that isn’t yours;",
          "don’t run denial-of-service tests, spam, or social engineering against our staff or users;",
          "give us a reasonable time to fix it before telling anyone else.",
        ]}
      />
      <P>If you act in good faith and within these rules, we won’t take legal action against you for your research.</P>
      <P>
        Machine-readable contact: <a className="underline" href="/.well-known/security.txt">/.well-known/security.txt</a>
        {c.statusUrl && (
          <>
            {" "}· Current status: <a className="underline" href={c.statusUrl}>{c.statusUrl}</a>
          </>
        )}
      </P>
    </>
  );
}
