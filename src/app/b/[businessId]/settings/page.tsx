import Link from "next/link";
import { ChevronRight, Download, FileSpreadsheet, KeyRound, ShieldCheck } from "lucide-react";
import { getBusinessContext } from "@/server/context";
import { aiAllowanceLeft, usageThisMonth } from "@/server/ownerChat";
import { AI_MODELS, aiModelInfo, modelForTurn } from "@/agent/models";
import { getClaims } from "@/lib/auth";
import { AccountCard } from "@/components/auth/AccountCard";
import { LegalLinks } from "@/components/legal/LegalLinks";
import { AiModelForm, BusinessForm, DeleteAccountForm, DeleteBusinessForm } from "@/components/settings/SettingsForms";
import { deleteMyAccount } from "@/app/account-actions";
import { addModuleFeature, buyAiCredit, deleteBusiness, saveAiModel, saveBusiness } from "../settings-actions";
import { featuresToAdd } from "@/modules/features";
import { ModuleFeatures } from "@/components/settings/ModuleFeatures";
import { CREDIT_PACKS, creditFromReturn, creditsForSale } from "@/server/aiCredit";
import { markupText, shopPrice } from "@/billing/markup";
import { tenantDb } from "@/lib/supabase/tenant";
import { getEntitlements } from "@/server/billing";
import { isSuperAdmin } from "@/server/superAdmin";
import { SuperAdminMark } from "@/components/settings/SuperAdminMark";

/** Settings: your account, the business, and everything it's connected to. */
export default async function SettingsPage({ params, searchParams }: PageProps<"/b/[businessId]/settings">) {
  const { businessId } = await params;
  // Back from buying AI credit: check the payment with Stripe and add it (once).
  const returned = (await searchParams).credit;
  const bought = typeof returned === "string" && creditsForSale() ? await creditFromReturn(tenantDb(businessId, "public"), businessId, returned).catch((e) => (console.error("ai credit return", e), null)) : null;
  // Fetched side by side, not one after another, so the page opens quickly.
  const [{ supabase, blueprint }, { data }, plan, superAdmin] = await Promise.all([getBusinessContext(businessId), getClaims(), getEntitlements(businessId), isSuperAdmin()]);
  const { data: role } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", data?.claims.sub ?? "").maybeSingle();
  const manager = role && ["owner", "admin"].includes(role.role);
  const [usage, allowance, { data: biz }] = manager
    ? await Promise.all([
        usageThisMonth(supabase, businessId),
        aiAllowanceLeft(supabase, businessId).catch(() => null),
        supabase.from("businesses").select("ai_model, created_at").eq("id", businessId).maybeSingle(),
      ])
    : [null, null, { data: null }];
  // The model the assistant uses right now (a new app's first day may use more than the default).
  const model = modelForTurn(biz?.ai_model, biz?.created_at);
  const base = `/b/${businessId}`;
  // Features the shop's module gained after this app was made, ready to add in one tap.
  const extras = manager ? featuresToAdd(blueprint).map(({ feature: f }) => ({ id: f.id, label: f.label, description: f.description })) : [];
  // What the owner sees is at the shop's price (AI cost × markup); super admins also see the cost.
  const m = allowance?.markup ?? 1;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Settings</h1>

      <section className="card">
        <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Your account</h2>
        <AccountCard />
        <DeleteAccountForm remove={deleteMyAccount} />
      </section>

      {manager && extras.length > 0 && (
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">More for your shop</h2>
          <ModuleFeatures features={extras} add={addModuleFeature.bind(null, businessId)} />
        </section>
      )}

      {manager && (
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Business</h2>
          <div className="p-5">
            <BusinessForm business={blueprint.business} save={saveBusiness.bind(null, businessId)} />
          </div>
        </section>
      )}

      {usage && (
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Assistant</h2>
          <div className="space-y-5 p-5">
            <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
              <p><span className="num text-[26px] font-medium tracking-[-0.03em]">${shopPrice(usage.cost, m).toFixed(2)}</span> <span className="text-[13px] text-muted">used this month (estimate)</span></p>
              {superAdmin && m !== 1 && (
                <p className="text-[13px] text-muted">Your AI cost <span className="num">${usage.cost.toFixed(2)}</span> · charged at {markupText(m)}<SuperAdminMark /></p>
              )}
              <p className="text-[13px] text-muted"><span className="num">{usage.turns}</span> assistant {usage.turns === 1 ? "reply" : "replies"} · {aiModelInfo(model).label}</p>
              <Link href={`${base}/settings/ai-usage`} className="text-[13px] text-accent hover:underline">See details</Link>
            </div>
            {usage.customerTurns > 0 && (
              <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line text-[13px]">
                <div className="bg-card px-3 py-2">
                  <dt className="text-muted">Building and running your app</dt>
                  <dd><span className="num font-medium">${shopPrice(usage.cost - usage.customerCost, m).toFixed(2)}</span> <span className="text-muted">· <span className="num">{usage.turns - usage.customerTurns}</span> {usage.turns - usage.customerTurns === 1 ? "reply" : "replies"}</span></dd>
                </div>
                <div className="bg-card px-3 py-2">
                  <dt className="text-muted">Answering customers (WhatsApp, texts)</dt>
                  <dd><span className="num font-medium">${shopPrice(usage.customerCost, m).toFixed(2)}</span> <span className="text-muted">· <span className="num">{usage.customerTurns}</span> {usage.customerTurns === 1 ? "reply" : "replies"}</span></dd>
                </div>
              </dl>
            )}
            {allowance && (
              <div>
                <div className="mb-1.5 flex items-baseline justify-between text-[13px]">
                  <span className="font-medium">AI credit</span>
                  <span className="text-muted"><span className="num">${allowance.shown.used.toFixed(2)}</span> of <span className="num">${allowance.shown.total.toFixed(2)}</span> used</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="AI credit used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(1, allowance.used / (allowance.total || 1)) * 100)}>
                  <div className={`h-full rounded-full ${allowance.left < 0.05 ? "bg-bad" : "tw-progress-fill bg-accent"}`} style={{ width: `${Math.min(100, (allowance.used / (allowance.total || 1)) * 100)}%` }} />
                </div>
                <p className="mt-1.5 text-[13px] text-muted">{allowance.left < 0.05 ? "Used up — the assistant is paused and customer messages come to your Inbox until you add credit. Everything you built keeps working." : `${plan.aiMonthlyUsd !== null ? `$${plan.aiMonthlyUsd} of assistant use is included each month with your plan; bought credit is used after that.` : "Free AI building is included with your app."} Replies to customers use it too.${creditsForSale() ? " Add credit any time to keep going." : " Buying more credit isn’t switched on yet (it needs Stripe set up on the server)."}`}</p>
                {bought && (
                  <p className="mt-2 rounded-md bg-accent-tint px-3 py-2 text-[13px] text-accent" role="status">
                    {bought.added ? <>Thanks — <span className="num">${(bought.price ?? shopPrice(bought.added, m)).toFixed(2)}</span> of AI credit added.</> : bought.paid ? "That credit is already added." : "The payment hasn’t gone through yet; the credit is added as soon as it does."}
                  </p>
                )}
                {creditsForSale() && (
                  <form action={buyAiCredit.bind(null, businessId)} className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-medium">Add credit</span>
                    {CREDIT_PACKS.map((c) => (
                      <button key={c} name="credit" value={c} className="btn-ghost border border-line">
                        <span className="num">${c}</span>
                      </button>
                    ))}
                  </form>
                )}
              </div>
            )}
            {/* The business's own choice (owners and admins, so always whoever created it): it decides how fast its AI credit goes. */}
            <div>
              <p className="mb-1 text-[13px] font-medium">Model</p>
              <p className="mb-3 text-[13px] text-muted">A smarter model gives better answers but uses your AI credit faster.</p>
              <AiModelForm current={model} models={AI_MODELS.map((m, i) => ({ id: m.id, label: m.label, hint: m.hint, cost: "$".repeat(i + 1) }))} save={saveAiModel.bind(null, businessId)} />
            </div>
          </div>
        </section>
      )}

      {superAdmin && (
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Tailor Waves<SuperAdminMark /></h2>
          <Link href="/control" className="flex items-center gap-3 px-4 py-3 hover:bg-ink/[0.025]">
            <ShieldCheck className="h-4 w-4 text-muted" />
            <span className="flex-1"><span className="block text-sm font-medium">Control center</span><span className="block text-[13px] text-muted">Every shop, invites, pricing and AI spend</span></span>
            <ChevronRight className="h-4 w-4 text-faint" />
          </Link>
          <Link href={`${base}/settings/code`} className="flex items-center gap-3 border-t border-line px-4 py-3 hover:bg-ink/[0.025]">
            <KeyRound className="h-4 w-4 text-muted" />
            <span className="flex-1"><span className="block text-sm font-medium">API & code</span><span className="block text-[13px] text-muted">API keys and server code for this shop</span></span>
            <ChevronRight className="h-4 w-4 text-faint" />
          </Link>
          <p className="border-t border-line px-4 py-2.5 text-[13px] text-muted">Shop owners don’t see anything marked Super admin.</p>
        </section>
      )}

      {/* Importing and downloading everything are for owners and admins. */}
      {manager && (
      <section className="card">
        <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Data</h2>
        <Link href={`${base}/import`} className="flex items-center gap-3 px-4 py-3 hover:bg-ink/[0.025]">
          <FileSpreadsheet className="h-4 w-4 text-muted" />
          <span className="flex-1"><span className="block text-sm font-medium">Import a spreadsheet</span><span className="block text-[13px] text-muted">Bring in clients, products, anything</span></span>
          <ChevronRight className="h-4 w-4 text-faint" />
        </Link>
        {/* A plain link: the browser downloads the zip as it's built. */}
        <a href={`${base}/export`} download className="flex items-center gap-3 border-t border-line px-4 py-3 hover:bg-ink/[0.025]">
          <Download className="h-4 w-4 text-muted" />
          <span className="flex-1"><span className="block text-sm font-medium">Download everything</span><span className="block text-[13px] text-muted">Every table (spreadsheet and JSON), files, messages and the setup, in one .zip</span></span>
          <ChevronRight className="h-4 w-4 text-faint" />
        </a>
      </section>
      )}

      {role?.role === "owner" && (
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Delete business</h2>
          <div className="p-5">
            <DeleteBusinessForm name={blueprint.business.name} remove={deleteBusiness.bind(null, businessId)} />
          </div>
        </section>
      )}

      <LegalLinks />
    </div>
  );
}
