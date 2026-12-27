import { notFound } from "next/navigation";
import { keepStaffOut, myRole } from "@/server/settingsAccess";
import { getBusinessContext } from "@/server/context";
import { functionsAvailable } from "@/server/functions";
import { CodeSettings, type KeyRow, type RunRow } from "@/components/code/CodeSettings";
import { removeApiKey, saveApiKey } from "../../code-actions";

export default async function CodeSettingsPage({ params }: PageProps<"/b/[businessId]/settings/code">) {
  const { businessId } = await params;
  // The business's own API keys and server code: its owners and admins (staff go back to General).
  await keepStaffOut(businessId);
  if (!["owner", "admin"].includes((await myRole(businessId)) ?? "")) notFound();
  const { supabase, blueprint } = await getBusinessContext(businessId);
  const [{ data: keys }, { data: runs }] = await Promise.all([
    supabase.rpc("business_secret_names", { bid: businessId }),
    supabase.from("function_runs").select("id, function_id, trigger, status, error, logs, started_at").eq("business_id", businessId).order("started_at", { ascending: false }).limit(20),
  ]);
  const app = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-5 text-[22px] font-semibold tracking-[-0.02em]">API keys & server code</h1>
      <CodeSettings
        available={functionsAvailable()}
        keys={(keys ?? []) as KeyRow[]}
        functions={(blueprint.functions ?? []).map((f) => ({ id: f.id, label: f.label, hosts: f.hosts, webhookUrl: f.webhook ? `${app}/api/hooks/${businessId}/${f.id}` : null }))}
        runs={(runs ?? []) as RunRow[]}
        save={saveApiKey.bind(null, businessId)}
        remove={removeApiKey.bind(null, businessId)}
      />
    </div>
  );
}
