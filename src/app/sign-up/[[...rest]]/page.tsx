import { SignUp } from "@clerk/nextjs";
import { AuthShell } from "@/components/auth/AuthShell";

/** Create an account (Clerk). Most people arrive here from onboarding, which resumes afterwards. */
export default function SignUpPage() {
  return (
    <AuthShell>
      <SignUp path="/sign-up" routing="path" signInUrl="/login" forceRedirectUrl="/start?resume=1" />
    </AuthShell>
  );
}
