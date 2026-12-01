"use client";

import Link from "next/link";
import { useClerk } from "@clerk/nextjs";
import { Sparkles } from "lucide-react";
import { useDarkMode } from "@/theme/useMode";
import { clerkAppearance } from "./clerkAppearance";

/**
 * The interview's last button when signed out: opens Clerk's sign-up over the page (Google, Apple
 * or an email code), so the answers stay; afterwards Clerk sends them to /start?resume=1 to build.
 */
export function SignUpToBuild({ withClerk, beforeOpen }: { withClerk: boolean; beforeOpen: () => void }) {
  if (!withClerk) {
    return <Link href="/demo" className="btn-primary"><Sparkles className="h-4 w-4" /> Try the demo</Link>;
  }
  return <OpenSignUp beforeOpen={beforeOpen} />;
}

function OpenSignUp({ beforeOpen }: { beforeOpen: () => void }) {
  const clerk = useClerk();
  const appearance = clerkAppearance(useDarkMode());
  return (
    <div className="flex flex-col items-end gap-2">
      <button
        type="button"
        className="btn-primary"
        onClick={() => {
          beforeOpen();
          clerk.openSignUp({ appearance, forceRedirectUrl: "/start?resume=1", signInForceRedirectUrl: "/start?resume=1" });
        }}
      >
        <Sparkles className="h-4 w-4" /> Create my account and build it
      </button>
      <p className="text-xs text-muted">
        Have an account?{" "}
        <button
          type="button"
          className="font-medium text-accent hover:underline"
          onClick={() => {
            beforeOpen();
            clerk.openSignIn({ appearance, forceRedirectUrl: "/start?resume=1", signUpForceRedirectUrl: "/start?resume=1" });
          }}
        >
          Sign in
        </button>
      </p>
    </div>
  );
}
