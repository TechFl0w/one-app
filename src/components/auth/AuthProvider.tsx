import { ClerkProvider } from "@clerk/nextjs";
import { isClerkConfigured } from "@/lib/clerkEnv";

/**
 * Clerk for sign-in, styled with the app's own tokens so its screens follow Ledger in light and
 * dark (and an owner's accent colour). Without Clerk keys (local demo) it renders children as-is.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  if (!isClerkConfigured()) return <>{children}</>;
  return (
    <ClerkProvider
      signInUrl="/login"
      signUpUrl="/sign-up"
      signInFallbackRedirectUrl="/"
      signUpFallbackRedirectUrl="/start?resume=1"
      appearance={{
        variables: {
          colorPrimary: "var(--accent)",
          colorForeground: "var(--ink)",
          colorMutedForeground: "var(--muted)",
          colorBackground: "var(--card)",
          colorInput: "var(--card)",
          colorInputForeground: "var(--ink)",
          colorNeutral: "var(--ink)",
          colorBorder: "var(--line)",
          colorDanger: "var(--bad)",
          colorSuccess: "var(--ok)",
          colorPrimaryForeground: "var(--on-accent)",
          fontFamily: "var(--font-body)",
          borderRadius: "6px",
        },
        elements: {
          card: "shadow-none border border-line rounded-[8px]",
          cardBox: "shadow-pop rounded-[12px]",
          formButtonPrimary: "shadow-none font-medium",
          footer: "bg-ground",
        },
      }}
    >
      {children}
    </ClerkProvider>
  );
}
