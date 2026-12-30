import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Wizard } from "@/components/onboarding/Wizard";
import { BusinessPicker } from "@/components/onboarding/BusinessPicker";
import { Logo } from "@/components/brand/Brand";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { ThemeStyle } from "@/theme/ThemeStyle";
import { buildBusiness } from "./actions";
import { claimLegacyAccount } from "@/server/account";
import { listBusinessCards } from "@/server/businessList";
import { getClaims } from "@/lib/auth";

/** Reading the owner's current website (a server action on this page) can take a minute. */
export const maxDuration = 180;

/**
 * Signed in: your businesses (straight into it when there's one), and the setup for a new one
 * (`?new=1`, or when there are none yet) on a page of its own.
 */
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const adding = (await searchParams).new === "1";
  const supabase = await createClient();
  await claimLegacyAccount(supabase);
  const [{ data: claims }, { count, error }] = await Promise.all([getClaims(), supabase.from("businesses").select("id", { count: "exact", head: true })]);
  if (error) throw new Error(error.message);
  const hasBusinesses = (count ?? 0) > 0;

  if (!adding && hasBusinesses) {
    const businesses = await listBusinessCards(supabase, claims?.claims.sub);
    if (businesses.length === 1) redirect(`/b/${businesses[0].id}`);
    if (businesses.length > 1) return <BusinessPicker businesses={businesses.map((b) => ({ id: b.id, name: b.name, kind: b.kind, kindLabel: b.kindLabel, role: b.role, test: b.test, logo: b.logo }))} />;
  }

  return (
    <div className="flex w-full flex-1 flex-col">
      <ThemeStyle />
      <header className="border-b border-line bg-rail/60">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          {hasBusinesses ? (
            <Link href="/" className="-ml-2 flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted hover:bg-ground hover:text-ink">
              <ArrowLeft className="h-4 w-4" aria-hidden /> Your businesses
            </Link>
          ) : (
            <Logo size={24} className="text-[15px] text-ink" />
          )}
          <ThemeToggle />
        </div>
      </header>
      <main className="flex flex-1 justify-center px-4 pb-16 pt-6 sm:pt-10">
        <Wizard build={buildBusiness} />
      </main>
    </div>
  );
}
