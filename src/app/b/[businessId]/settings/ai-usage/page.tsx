import { isSuperAdmin } from "@/server/superAdmin";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { getBusinessContext } from "@/server/context";
import { getClaims } from "@/lib/auth";
import { loadBusinessAiUsage } from "@/server/aiSpend";
import { modelLabel, tokensText, usd, WHO_LABEL } from "@/billing/aiSpend";
import { keepStaffOut } from "@/server/settingsAccess";
import { aiMarkup } from "@/server/aiMarkup";
import { markupText, shopPrice } from "@/billing/markup";
import { SuperAdminMark } from "@/components/settings/SuperAdminMark";
import { AI_MODELS } from "@/agent/models";

/** The model as owners know it (Fast, Balanced, Best); super admins also see its id. */
const aiModelLabel = (id: string) => AI_MODELS.find((m) => m.id === id)?.label ?? "Other model";

/**
 * Settings › Assistant use: what the assistant cost this business in a month, by day, by who ran
 * it (you, others on the team, customer replies) and by model. Owners and admins only (whoever
 * created the business is its owner). Amounts are at the shop's price (AI cost × markup), like the
 * Settings total; super admins also see the AI cost and the markup.
 */
export default async function AiUsagePage({ params, searchParams }: PageProps<"/b/[businessId]/settings/ai-usage">) {
  const { businessId } = await params;
  await keepStaffOut(businessId);
  const [{ supabase }, { data: claims }] = await Promise.all([getBusinessContext(businessId), getClaims()]);
  const me = (claims?.claims.sub as string | undefined) ?? "";
  const { data: role } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", me).maybeSingle();
  if (!role || !["owner", "admin"].includes(role.role)) notFound();
  const [{ range, usage }, markup, superAdmin] = await Promise.all([loadBusinessAiUsage(supabase, businessId, me, (await searchParams).month), aiMarkup(businessId), isSuperAdmin()]);
  const price = (cost: number) => usd(shopPrice(cost, markup));
  const base = `/b/${businessId}/settings`;
  const top = Math.max(...usage.byDay.map((d) => d.cost), 0.0001);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href={base} className="inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink">
        <ChevronLeft className="h-4 w-4" /> Settings
      </Link>
      <div className="flex flex-wrap items-baseline gap-3">
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Assistant use · {range.label}</h1>
        <nav className="flex gap-3 text-[13px]">
          <Link className="text-accent hover:underline" href={`${base}/ai-usage?month=${range.previous}`}>Earlier month</Link>
          {range.next && <Link className="text-accent hover:underline" href={`${base}/ai-usage?month=${range.next}`}>Later month</Link>}
        </nav>
      </div>

      <section className="card">
        <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2 p-5">
          <p><span className="num text-[26px] font-medium tracking-[-0.03em]">{price(usage.cost)}</span> <span className="text-[13px] text-muted">of AI use (estimate)</span></p>
          {superAdmin && markup !== 1 && (
            <p className="text-[13px] text-muted">AI cost <span className="num">{usd(usage.cost)}</span> · charged at {markupText(markup)}<SuperAdminMark /></p>
          )}
          <p className="text-[13px] text-muted">
            <span className="num">{usage.turns}</span> assistant {usage.turns === 1 ? "reply" : "replies"} · <span className="num">{tokensText(usage.tokens.input + usage.tokens.cacheRead + usage.tokens.cacheWrite)}</span> tokens read · <span className="num">{tokensText(usage.tokens.output)}</span> written
          </p>
        </div>
        {usage.byWho.length > 0 && (
          <dl className={`grid grid-cols-1 gap-px border-t border-line bg-line text-[13px] ${usage.byWho.length === 3 ? "sm:grid-cols-3" : usage.byWho.length === 2 ? "sm:grid-cols-2" : ""}`}>
            {usage.byWho.map((w) => (
              <div key={w.who} className="bg-card px-4 py-3">
                <dt className="text-muted">{WHO_LABEL[w.who]}</dt>
                <dd><span className="num font-medium">{price(w.cost)}</span> <span className="text-muted">· <span className="num">{w.turns}</span> {w.turns === 1 ? "reply" : "replies"}</span></dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      {!usage.turns && <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">The assistant wasn’t used this month.</p>}

      {usage.byDay.length > 0 && (
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">By day</h2>
          <ul className="divide-y divide-line-soft">
            {usage.byDay.map((d) => (
              <li key={d.day} className="flex items-center gap-3 px-4 py-2 text-[13px]">
                <span className="w-24 shrink-0 text-muted">{new Date(`${d.day}T00:00:00Z`).toLocaleDateString("en", { day: "numeric", month: "short", timeZone: "UTC" })}</span>
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-line" aria-hidden>
                  <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.max(2, (d.cost / top) * 100)}%` }} />
                </span>
                <span className="num w-16 text-right font-medium">{price(d.cost)}</span>
                <span className="w-20 text-right text-muted"><span className="num">{d.turns}</span> {d.turns === 1 ? "reply" : "replies"}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {usage.byModel.length > 0 && (
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">By model</h2>
          <ul className="divide-y divide-line-soft">
            {usage.byModel.map((m) => (
              <li key={m.model} className="flex items-center justify-between px-4 py-2 text-[13px]">
                <span>{superAdmin ? modelLabel(m.model) : aiModelLabel(m.model)}</span>
                <span><span className="num font-medium">{price(m.cost)}</span> <span className="text-muted">· <span className="num">{m.turns}</span> {m.turns === 1 ? "reply" : "replies"}</span></span>
              </li>
            ))}
          </ul>
          {usage.fallbackRequests > 0 && (
            <p className="border-t border-line px-4 py-2 text-[12px] text-muted">
              <span className="num">{usage.fallbackRequests}</span> of the model calls were answered by a backup model after the chosen one declined; they’re counted at that model’s price.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
