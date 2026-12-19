import { LegalLinks } from "@/components/legal/LegalLinks";
import { Logo } from "@/components/brand/Brand";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { Wizard } from "@/components/onboarding/Wizard";
import { isClerkConfigured } from "@/lib/clerkEnv";
import { buildBusiness } from "../actions";

/** Reading their current website (its pages, then the model) can take a couple of minutes. */
export const maxDuration = 180;

/**
 * Onboarding. Anyone can answer the questions; signing up happens at the end, in place, and the
 * app is built right after (`?resume=1`) with the same answers.
 */
export default async function Start({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const clerk = isClerkConfigured();
  const userId = clerk ? (await auth()).userId : null;
  const resume = (await searchParams).resume === "1";
  // Signed in without answers to resume: the home page lists their businesses (or the interview).
  if (userId && !resume) redirect("/");
  return (
    <main className="flex flex-1 items-start justify-center p-4 py-10">
      <div className="flex w-full flex-col items-center gap-6">
        <Logo size={40} className="text-ink" />
        <Wizard build={userId ? buildBusiness : undefined} resume={resume} signUp={clerk} />
        <LegalLinks agree={!userId} />
      </div>
    </main>
  );
}
