import Link from "next/link";
import { LegalLinks } from "@/components/legal/LegalLinks";
import { Logo } from "@/components/brand/Brand";

/** Frame for the sign-in screens: the Tailor Waves mark, the form, and a way to look around first. */
export function AuthShell({ children, signUp }: { children: React.ReactNode; signUp?: boolean }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-4 py-10">
      <Link href="/start" aria-label="Tailor Waves" className="text-ink">
        <Logo size={40} />
      </Link>
      {children}
      <p className="text-xs text-muted">
        Just looking? <Link href="/demo" className="font-medium text-accent hover:underline">Try the demo salon</Link>
      </p>
      <LegalLinks agree={signUp} />
    </main>
  );
}
