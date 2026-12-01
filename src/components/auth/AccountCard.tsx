"use client";

import { useClerk, useUser } from "@clerk/nextjs";
import { LogOut, UserRound } from "lucide-react";
import { useDarkMode } from "@/theme/useMode";
import { clerkAppearance } from "./clerkAppearance";

/** Your account: who you're signed in as, Clerk's account manager (name, email, password, sign-in methods), sign out. */
export function AccountCard() {
  const { user } = useUser();
  const { openUserProfile, signOut } = useClerk();
  const dark = useDarkMode();
  const name = user?.fullName || user?.primaryEmailAddress?.emailAddress || "";
  return (
    <div className="flex flex-wrap items-center gap-3 p-4">
      {user?.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- Clerk-hosted avatar
        <img src={user.imageUrl} alt="" className="h-9 w-9 rounded-full border border-line" />
      ) : (
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent-tint text-accent"><UserRound className="h-4 w-4" /></span>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{name || "Signed in"}</p>
        {user?.fullName && <p className="truncate text-[13px] text-muted">{user.primaryEmailAddress?.emailAddress}</p>}
      </div>
      <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => openUserProfile({ appearance: clerkAppearance(dark) })}>Manage account</button>
      <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => void signOut({ redirectUrl: "/login" })}>
        <LogOut className="h-4 w-4" /> Sign out
      </button>
    </div>
  );
}
