import Link from "next/link";

/** The small print under sign-in, sign-up and onboarding. */
export function LegalLinks({ agree }: { agree?: boolean }) {
  const a = "underline hover:text-ink";
  if (agree)
    return (
      <p className="text-center text-xs text-muted">
        By creating an account you agree to the <Link href="/legal/terms" className={a}>Terms</Link> and the{" "}
        <Link href="/legal/privacy" className={a}>Privacy policy</Link>.
      </p>
    );
  return (
    <p className="text-center text-xs text-muted">
      <Link href="/legal/terms" className={a}>Terms</Link> · <Link href="/legal/privacy" className={a}>Privacy</Link> ·{" "}
      <Link href="/legal/security" className={a}>Security</Link>
    </p>
  );
}
