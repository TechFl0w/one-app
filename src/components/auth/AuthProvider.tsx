import { ClerkProvider } from "@clerk/nextjs";
import { isClerkConfigured } from "@/lib/clerkEnv";
import { clerkAppearance } from "./clerkAppearance";

/**
 * Clerk for sign-in, in the Ledger palette (light here; screens and pop-ups switch to the dark
 * palette when the app is dark). Without Clerk keys (local demo) it renders children as-is.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  if (!isClerkConfigured()) return <>{children}</>;
  return (
    <ClerkProvider
      signInUrl="/login"
      signUpUrl="/sign-up"
      signInFallbackRedirectUrl="/"
      signUpFallbackRedirectUrl="/"
      appearance={clerkAppearance()}
    >
      {children}
    </ClerkProvider>
  );
}
