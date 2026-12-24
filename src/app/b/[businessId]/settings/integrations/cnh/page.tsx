import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getBusinessContext } from "@/server/context";
import { tenantDb } from "@/lib/supabase/tenant";
import { cnhConfigured, farmTables } from "@/integrations/cnhFieldOps";
import { cnhStatus } from "@/server/cnhFieldOps";
import { CnhCard } from "@/components/settings/CnhCard";
import { disconnectCnhAccount, syncCnh } from "../../../cnh-actions";
import { keepStaffOut } from "@/server/settingsAccess";

/** Connect the farm's CNH FieldOps account (Case IH, New Holland, Steyr), see how it's doing, bring machines in. */
export default async function CnhIntegrationPage({ params, searchParams }: PageProps<"/b/[businessId]/settings/integrations/cnh">) {
  const { businessId } = await params;
  await keepStaffOut(businessId);
  const sp = await searchParams;
  const msg = typeof sp.cnh === "string" ? sp.cnh : undefined;
  const { supabase, blueprint: bp, userId } = await getBusinessContext(businessId);
  const base = `/b/${businessId}`;
  const { data: me } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId ?? "").maybeSingle();
  const canManage = !!me && ["owner", "admin"].includes(me.role as string);
  const configured = cnhConfigured();
  const status = configured ? await cnhStatus(tenantDb(businessId), businessId).catch(() => null) : null;

  return (
    <div className="mx-auto max-w-2xl">
      <Link href={`${base}/settings/integrations`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Integrations
      </Link>
      <h1 className="text-[22px] font-semibold tracking-[-0.02em]">CNH FieldOps</h1>
      <p className="mb-5 mt-1 text-sm text-muted">Bring your Case IH and New Holland machines and their hours in from FieldOps, so nobody types them twice.</p>
      <CnhCard
        configured={configured}
        hasFarm={!!farmTables(bp)}
        canManage={canManage}
        connectHref={`/api/integrations/cnh/start?business=${businessId}`}
        equipmentHref={`${base}/p/pg_equipment`}
        status={status}
        timezone={bp.business.timezone}
        msg={msg}
        syncNow={syncCnh.bind(null, businessId)}
        disconnect={disconnectCnhAccount.bind(null, businessId)}
      />
    </div>
  );
}
