import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Wizard } from "@/components/onboarding/Wizard";
import { buildBusiness } from "./actions";
import { claimLegacyAccount } from "@/server/account";

export default async function Home() {
  const supabase = await createClient();
  await claimLegacyAccount(supabase);
  const { data: businesses, error } = await supabase.from("businesses").select("id, name").order("created_at");
  if (error) throw new Error(error.message);

  if (businesses.length === 1) redirect(`/b/${businesses[0].id}`);

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-4">
      {businesses.length > 1 && (
        <div className="card w-full max-w-md p-5">
          <h2 className="mb-3 text-[15px] font-semibold">Your businesses</h2>
          <ul className="space-y-1">
            {businesses.map((b) => (
              <li key={b.id}>
                <Link className="block rounded-md px-3 py-2 text-sm hover:bg-ink/[0.025]" href={`/b/${b.id}`}>{b.name}</Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Wizard build={buildBusiness} />
    </main>
  );
}
