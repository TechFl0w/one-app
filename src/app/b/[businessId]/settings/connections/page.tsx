import { headers } from "next/headers";
import { getBusinessContext } from "@/server/context";
import { mcpBusinessUrl } from "@/mcp/urls";
import { mcpUrl } from "@/server/mcp";
import { Connections, type TokenRow } from "@/components/mcp/Connections";
import { listOAuthClients } from "@/server/oauthClients";
import { createOAuthClientAction, createTokenAction, removeOAuthClientAction, revokeTokenAction } from "../../mcp-actions";

export default async function ConnectionsPage({ params, searchParams }: PageProps<"/b/[businessId]/settings/connections">) {
  const { businessId } = await params;
  const { app } = await searchParams;
  const { supabase } = await getBusinessContext(businessId);
  const { data } = await supabase
    .from("api_tokens")
    .select("id, name, hint, created_at, last_used_at")
    .eq("business_id", businessId)
    .is("revoked_at", null)
    .order("created_at", { ascending: false });
  const clients = await listOAuthClients(businessId).catch(() => []);
  // The address must be this deployment's own: sign-in details are made in the sign-in service this
  // server uses, and the address's discovery document points the app at that same service. On staging
  // and previews NEXT_PUBLIC_APP_URL can name another deployment, which made Muse's Client ID "unknown".
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  const url = host ? mcpBusinessUrl(`${proto}://${host}`, businessId) : mcpUrl(businessId);
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-5 text-[22px] font-semibold tracking-[-0.02em]">Connect AI apps</h1>
      <Connections url={url} tokens={(data ?? []) as TokenRow[]} create={createTokenAction.bind(null, businessId)} revoke={revokeTokenAction.bind(null, businessId)} initialApp={typeof app === "string" ? app : undefined}
        clients={clients} createClient={createOAuthClientAction.bind(null, businessId)} removeClient={removeOAuthClientAction.bind(null, businessId)} />
    </div>
  );
}
