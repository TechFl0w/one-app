import { isSuperAdmin } from "@/server/superAdmin";
import { headers } from "next/headers";
import { getBusinessContext } from "@/server/context";
import { clerkFrontendApi, mcpBusinessUrl } from "@/mcp/urls";
import { mcpUrl } from "@/server/mcp";
import { Connections, type TokenRow } from "@/components/mcp/Connections";
import { ConnectionCheck, type CheckResult } from "@/components/mcp/ConnectionCheck";
import { listOAuthClients } from "@/server/oauthClients";
import { CHECK_LABEL } from "@/server/mcpCheck";
import { createOAuthClientAction, createTokenAction, removeOAuthClientAction, revokeTokenAction } from "../../mcp-actions";
import { keepStaffOut } from "@/server/settingsAccess";

export default async function ConnectionsPage({ params, searchParams }: PageProps<"/b/[businessId]/settings/connections">) {
  const { businessId } = await params;
  await keepStaffOut(businessId);
  const sp = await searchParams;
  // After a check with sign-in details, open the Muse tab again (its details list shows the check cleaned up).
  const app = sp.app ?? (sp.mode === "details" ? "muse" : undefined);
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const result: CheckResult = { check: one("check"), mode: one("mode"), signin: one("signin"), tools: one("tools"), same: one("same"), step: one("step"), why: one("why") };
  const [{ supabase }, admin] = await Promise.all([getBusinessContext(businessId), isSuperAdmin()]);
  const { data } = await supabase
    .from("api_tokens")
    .select("id, name, hint, created_at, last_used_at")
    .eq("business_id", businessId)
    .is("revoked_at", null)
    .order("created_at", { ascending: false });
  const clients = (await listOAuthClients(businessId).catch(() => [])).filter((c) => c.label !== CHECK_LABEL);
  // The address must be this deployment's own: sign-in details are made in the sign-in service this
  // server uses, and the address's discovery document points the app at that same service. On staging
  // and previews NEXT_PUBLIC_APP_URL can name another deployment, which made Muse's Client ID "unknown".
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  const url = host ? mcpBusinessUrl(`${proto}://${host}`, businessId) : mcpUrl(businessId);
  const signin = clerkFrontendApi(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "");
  // Staging and previews are separate copies with their own accounts: say so where it matters most.
  const copy = process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production" ? (host ?? "this test copy") : null;
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-5 text-[22px] font-semibold tracking-[-0.02em]">Connect AI apps</h1>
      {copy && (
        <p className="mb-5 rounded-md border border-line bg-ground px-3 py-2 text-sm">
          This is a test copy of Tailor Waves (<span className="num">{copy}</span>), with its own accounts. Connect an AI app here with this page’s address, and it signs in with your account on this copy, never your live one.
        </p>
      )}
      <Connections url={url} tokens={(data ?? []) as TokenRow[]} create={createTokenAction.bind(null, businessId)} revoke={revokeTokenAction.bind(null, businessId)} initialApp={typeof app === "string" ? app : undefined}
        clients={clients} createClient={createOAuthClientAction.bind(null, businessId)} removeClient={removeOAuthClientAction.bind(null, businessId)} />
      {/* Testing the sign-in end to end is a platform tool: super admins only. */}
      {admin && (
        <div className="mt-5">
          <ConnectionCheck businessId={businessId} signinHost={signin ? new URL(signin).host : null} result={result} superAdmin />
        </div>
      )}
    </div>
  );
}
