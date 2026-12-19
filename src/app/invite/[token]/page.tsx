import type { Metadata } from "next";
import Link from "next/link";
import { getClaims, verifiedEmail } from "@/lib/auth";
import { loadInvite, maskEmail } from "@/server/ownerInvites";
import { AuthShell } from "@/components/auth/AuthShell";
import { OpenShop } from "./OpenShop";

export const metadata: Metadata = { title: "Your shop on Tailor Waves", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * A shop owner's invite link. Signed out: "Open my shop" signs them in as themselves (a new account
 * needs no password). Signed in with the invited email: the shop becomes theirs. Opening the page
 * changes nothing by itself, so mail scanners that follow links can't use the invite up.
 */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await loadInvite(token);
  const [{ data }, email] = await Promise.all([getClaims(), verifiedEmail().catch(() => null)]);
  const signedIn = !!data?.claims.sub;

  const box = (title: string, body: React.ReactNode) => (
    <AuthShell>
      <div className="card w-full max-w-md space-y-3 p-6">
        <h1 className="text-[18px] font-semibold tracking-[-0.01em]">{title}</h1>
        {body}
      </div>
    </AuthShell>
  );

  if (!invite) return box("This link doesn’t work", <p className="text-sm text-muted">Check that you opened the whole link from the email, or ask the person who set up your shop for a new one.</p>);
  if (invite.state === "accepted")
    return box(invite.role === "owner" ? `${invite.businessName} is already set up` : "This invite has been used", (
      <p className="text-sm text-muted">
        This invite has been used. <Link href="/login" className="text-accent hover:underline">Sign in</Link> with the email it was sent to.
      </p>
    ));
  if (invite.state === "revoked" || invite.state === "expired")
    return box("This invite has ended", <p className="text-sm text-muted">{invite.state === "expired" ? "The link has expired." : "The invite was cancelled."} Ask the person who set up your shop for a new one.</p>);

  // A team invite (Settings › Team): they join the shop as admin or staff.
  if (invite.role !== "owner")
    return box(`Join ${invite.businessName} on Tailor Waves`, (
      <>
        <p className="text-sm text-muted">
          You’ve been added as {invite.role === "admin" ? "an admin" : "staff"}. This invite is for <span className="font-medium text-ink">{invite.maskedEmail}</span>.
        </p>
        <OpenShop token={token} signedIn={signedIn} signedInAs={signedIn && email ? maskEmail(email) : null} label="Join the team" />
      </>
    ));
  const free = invite.freeDays > 0 ? `It’s free for the first ${invite.freeDays === 30 ? "month" : `${invite.freeDays} days`}, starting today.` : null;
  return box(`${invite.businessName} is ready for you`, (
    <>
      <p className="text-sm text-muted">
        This invite is for <span className="font-medium text-ink">{invite.maskedEmail}</span>. {free}
      </p>
      <OpenShop token={token} signedIn={signedIn} signedInAs={signedIn && email ? maskEmail(email) : null} />
    </>
  ));
}
