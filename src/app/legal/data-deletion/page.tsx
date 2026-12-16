import Link from "next/link";
import { company } from "@/legal/company";
import { H1, H2, List, P } from "@/legal/Prose";

export const metadata = { title: "Delete your data — Tailor Waves" };

/**
 * Data deletion instructions: the page Meta (Instagram, Facebook) and other platforms link to as the
 * app's "User data deletion" URL. Public, plain steps, and an email for anything the steps don't cover.
 */
export default function DataDeletionPage() {
  const c = company();
  return (
    <>
      <H1>Delete your data</H1>
      <P>
        You can remove what Tailor Waves holds about you yourself, at any time. What’s removed goes from the live system at once and from our backups within 35 days. Pick what you want to remove:
      </P>

      <H2>Data from a connected Instagram, Facebook, TikTok or YouTube account</H2>
      <List
        items={[
          "In Tailor Waves, open Settings › Integrations, find the account and choose Disconnect. This deletes the access key and everything we copied from that account: comments, statistics and posts waiting to go out. Posts already published stay on the platform; delete those there.",
          "Or remove Tailor Waves at the platform: on Facebook and Instagram, open Settings, find “Apps and websites” and remove Tailor Waves; on YouTube, remove its access at myaccount.google.com/permissions; on TikTok, open Settings and privacy, find the apps that have access to your account and remove Tailor Waves.",
          "Removing access at the platform stops us using the account straight away. If you’d also like the copied comments and statistics deleted without signing in to Tailor Waves, email us (below) and we’ll do it.",
        ]}
      />

      <H2>A whole business</H2>
      <P>
        The business owner can delete the business in Settings › General › Delete business. This removes all of its records, files, messages, website and connected accounts, for everyone.
      </P>

      <H2>Your account</H2>
      <P>
        Go to Settings › Your account › Delete my account. This removes your sign-in and your personal details, and takes you out of every business you’re part of. Businesses you own need to be deleted first.
      </P>

      <H2>If you’re a customer of a business</H2>
      <P>
        If you booked, bought from or messaged a business that uses Tailor Waves, or commented on its social media posts, that business decides what it keeps. Ask the business first; if you can’t reach
        it, email us and we’ll help.
      </P>

      <H2>Ask us to do it</H2>
      <P>
        Email {c.privacyEmail} with the subject “Delete my data”, from the email address on your account if you have one, and say which account or business it’s about. We’ll confirm when it’s done,
        within 30 days. More in our <Link className="underline" href="/legal/privacy">privacy policy</Link>.
      </P>
    </>
  );
}
