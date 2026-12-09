import { ThemedSignUp as SignUp } from "@/components/auth/ClerkScreens";
import { AuthShell } from "@/components/auth/AuthShell";

/**
 * Create an account (Clerk) without the setup questions: for owners whose account predates Clerk
 * (the home page then moves their businesses over) and people invited to a business. New owners
 * sign up from /start instead, which builds their app afterwards.
 */
export default function SignUpPage() {
  return (
    <AuthShell signUp>
      <SignUp path="/sign-up" routing="path" signInUrl="/login" forceRedirectUrl="/" signInForceRedirectUrl="/" />
    </AuthShell>
  );
}
