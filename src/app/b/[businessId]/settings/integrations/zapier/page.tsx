import Link from "next/link";
import { headers } from "next/headers";
import { ArrowLeft } from "lucide-react";
import { getBusinessContext } from "@/server/context";
import { ZapierCard } from "@/components/settings/ZapierCard";
import { createZapierKeyAction, revokeTokenAction } from "../../../mcp-actions";
import { ZAPIER_KEY_NAME } from "@/integrations/zapier";

/** Zapier: one key per Zapier account, shown once; Zaps act for the person who made it. */
export default async function ZapierPage({ params }: PageProps<"/b/[businessId]/settings/integrations/zapier">) {
  const { businessId } = await params;
  const { supabase } = await getBusinessContext(businessId);
  const { data } = await supabase
    .from("api_tokens")
    .select("id, name, hint, created_at, last_used_at")
    .eq("business_id", businessId)
    .is("revoked_at", null)
    .like("name", `${ZAPIER_KEY_NAME}%`)
    .order("created_at", { ascending: false });
  // Staging and previews are separate copies: Zapier has to be told their address.
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  const server = process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production" && host ? `${proto}://${host}` : null;
  const invite = process.env.ZAPIER_INVITE_URL?.startsWith("https://zapier.com/") ? process.env.ZAPIER_INVITE_URL : null;
  return (
    <div className="mx-auto max-w-2xl">
      <Link href={`/b/${businessId}/settings/integrations`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Integrations
      </Link>
      <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Zapier</h1>
      <p className="mb-5 mt-1 text-sm text-muted">Link your business to thousands of other apps: send new enquiries to a spreadsheet, add bookings to your email list, and more.</p>
      <ZapierCard
        keys={data ?? []}
        inviteUrl={invite}
        server={server}
        create={createZapierKeyAction.bind(null, businessId)}
        revoke={revokeTokenAction.bind(null, businessId)}
      />
    </div>
  );
}
