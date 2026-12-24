"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useClerk } from "@clerk/nextjs";
import { acceptShop, openShopSignedOut } from "./actions";

/** The one button on the invite page, and a way out when someone else is signed in on this device. */
export function OpenShop({ token, signedIn, signedInAs, label = "Open my shop" }: { token: string; signedIn: boolean; signedInAs: string | null; label?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { signOut } = useClerk();
  const a = "underline hover:text-ink";

  const open = () =>
    start(async () => {
      setError(null);
      const r = await (signedIn ? acceptShop(token) : openShopSignedOut(token));
      if (r?.error) setError(r.error);
    });

  return (
    <div className="space-y-3">
      <button type="button" className="btn-primary w-full py-2 text-sm" disabled={pending} onClick={open}>
        {pending ? "Opening…" : label}
      </button>
      {!signedIn && (
        <p className="text-xs text-muted">
          No password needed: this link signs you in with your email. By continuing you agree to the{" "}
          <Link href="/legal/terms" className={a}>Terms</Link> and the <Link href="/legal/privacy" className={a}>Privacy policy</Link>.
        </p>
      )}
      {signedIn && (
        <p className="text-xs text-muted">
          You’re signed in{signedInAs ? ` as ${signedInAs}` : ""}. Not you?{" "}
          <button type="button" className={a} onClick={() => signOut({ redirectUrl: `/invite/${token}` })}>
            Sign out
          </button>{" "}
          and open the link again.
        </p>
      )}
      {error && <p className="text-sm text-bad">{error}</p>}
    </div>
  );
}
