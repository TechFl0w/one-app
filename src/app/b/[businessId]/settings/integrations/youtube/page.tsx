import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getBusinessContext } from "@/server/context";
import { tenantDb } from "@/lib/supabase/tenant";
import { youtubeConfigured } from "@/integrations/youtube";
import { youtubeStatus } from "@/server/youtube";
import { YoutubeCard } from "@/components/settings/YoutubeCard";
import { disconnectYoutubeChannel, syncYoutube } from "../../../youtube-actions";
import { keepStaffOut } from "@/server/settingsAccess";

/** Connect the business's YouTube channel, see how the connection is doing, sync or disconnect. */
export default async function YoutubeIntegrationPage({ params, searchParams }: PageProps<"/b/[businessId]/settings/integrations/youtube">) {
  const { businessId } = await params;
  await keepStaffOut(businessId);
  const sp = await searchParams;
  const msg = typeof sp.youtube === "string" ? sp.youtube : undefined;
  const { supabase, blueprint: bp, userId } = await getBusinessContext(businessId);
  const base = `/b/${businessId}`;
  const { data: me } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId ?? "").maybeSingle();
  const canManage = !!me && ["owner", "admin"].includes(me.role as string);
  const configured = youtubeConfigured();
  const status = configured ? await youtubeStatus(tenantDb(businessId), businessId).catch(() => null) : null;

  return (
    <div className="mx-auto max-w-2xl">
      <Link href={`${base}/settings/integrations`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Integrations
      </Link>
      <h1 className="text-[22px] font-semibold tracking-[-0.02em]">YouTube</h1>
      <p className="mb-5 mt-1 text-sm text-muted">Post videos, answer comments and see your channel’s stats without leaving the app.</p>
      <YoutubeCard
        configured={configured}
        canManage={canManage}
        connectHref={`/api/integrations/youtube/start?business=${businessId}`}
        inboxHref={`${base}/youtube`}
        status={status}
        timezone={bp.business.timezone}
        msg={msg}
        syncNow={syncYoutube.bind(null, businessId)}
        disconnect={disconnectYoutubeChannel.bind(null, businessId)}
      />
    </div>
  );
}
