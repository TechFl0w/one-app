import { ThemedSignIn as SignIn } from "@/components/auth/ClerkScreens";
import { AuthShell } from "@/components/auth/AuthShell";

/** Sign in (Clerk): Google, Apple, email code or password, whatever is switched on in Clerk. */
export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { next } = await searchParams;
  const to = typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  return (
    <AuthShell>
      <SignIn path="/login" routing="path" signUpUrl="/sign-up" forceRedirectUrl={to} signUpForceRedirectUrl={to} />
    </AuthShell>
  );
}
