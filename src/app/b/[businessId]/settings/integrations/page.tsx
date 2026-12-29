import Link from "next/link";
import { Bot, CalendarDays, ChevronRight, CreditCard, FileSpreadsheet, Globe, Mail, Megaphone, MessageCircle, Tractor, Video, Zap, type Plug } from "lucide-react";
import { ZAPIER_KEY_NAME } from "@/integrations/zapier";
import { getBusinessContext } from "@/server/context";
import { tenantDb } from "@/lib/supabase/tenant";
import { getAccount, stripeConfigured } from "@/server/payments";
import { getLine, whatsappConfigured } from "@/server/whatsapp";
import { resendClient } from "@/server/email";
import { listConnections } from "@/server/googleCalendar";
import { googleConfigured } from "@/integrations/googleCalendar";
import { mailchimpConfigured } from "@/integrations/mailchimp";
import { getStatus as mailchimpStatus } from "@/server/mailchimp";
import { listingProgress } from "@/integrations/listings";
import { listOAuthClients } from "@/server/oauthClients";
import { youtubeConfigured } from "@/integrations/youtube";
import { youtubeStatus } from "@/server/youtube";
import { keepStaffOut } from "@/server/settingsAccess";
import { cnhConfigured, farmTables } from "@/integrations/cnhFieldOps";
import { cnhStatus } from "@/server/cnhFieldOps";
import { AppIcon } from "@/components/ui/AppIcon";
import type { AppId } from "@/components/ui/appMarks";

type Health = "on" | "off" | "attention" | "soon";
const PILL: Record<Health, [string, string]> = {
  on: ["Connected", "bg-[color-mix(in_srgb,var(--ok)_11%,var(--card))] text-[color-mix(in_srgb,var(--ok)_85%,var(--ink))]"],
  off: ["Not set up", "bg-line-soft text-muted"],
  attention: ["Needs attention", "bg-[color-mix(in_srgb,var(--warn)_13%,var(--card))] text-[color-mix(in_srgb,var(--warn)_85%,var(--ink))]"],
  soon: ["Coming soon", "bg-line-soft text-muted"],
};
const BADGE = "inline-flex items-center gap-1.5 rounded px-1.5 text-xs font-medium leading-[18px] whitespace-nowrap";
const DOT = <span aria-hidden className="h-1.5 w-1.5 rounded-[2px] bg-current" />;

type Row = { icon: typeof Plug; app?: AppId; title: string; health: Health; text: string; href: string; download?: boolean };

/**
 * Integrations, short: one line per connection, what needs the owner first, then what's connected,
 * then what's left to set up. Each line opens its own page; the full list of apps is one tap away.
 */
export default async function IntegrationsPage({ params }: PageProps<"/b/[businessId]/settings/integrations">) {
  const { businessId } = await params;
  await keepStaffOut(businessId);
  const { supabase, blueprint: bp } = await getBusinessContext(businessId);
  const base = `/b/${businessId}`;
  const s = `${base}/settings/integrations`;
  const admin = tenantDb(businessId);
  const sc = bp.scheduling;
  const youtube = youtubeConfigured();
  // CNH FieldOps only shows on farms (the Farm Hub equipment and hours tables).
  const farm = !!farmTables(bp);
  const [account, line, tokens, clients, googleConns, mcStatus, ytStatus, zapier, cnh] = await Promise.all([
    getAccount(supabase, businessId).catch(() => null),
    getLine(supabase, businessId).catch(() => null),
    supabase.from("api_tokens").select("id", { count: "exact", head: true }).eq("business_id", businessId).is("revoked_at", null),
    listOAuthClients(businessId).catch(() => []),
    googleConfigured() && sc ? listConnections(admin, businessId).catch(() => []) : Promise.resolve([]),
    mailchimpConfigured() ? mailchimpStatus(admin, businessId).catch(() => null) : Promise.resolve(null),
    youtube ? youtubeStatus(admin, businessId).catch(() => null) : Promise.resolve(null),
    supabase.from("api_tokens").select("last_used_at").eq("business_id", businessId).is("revoked_at", null).like("name", `${ZAPIER_KEY_NAME}%`),
    farm && cnhConfigured() ? cnhStatus(admin, businessId).catch(() => null) : Promise.resolve(null),
  ]);
  const invoices = bp.documents?.some((d) => d.kind === "invoice");
  const listings = listingProgress(bp);
  const listed = [listings.google.bookingLink].filter(Boolean).length;
  const zapierKeys = zapier.data ?? [];
  const zapierUsed = zapierKeys.some((k) => k.last_used_at);
  const aiApps = Math.max(0, (tokens.count ?? 0) - zapierKeys.length) + clients.length;
  const googleOk = googleConns.filter((c) => c.ok);
  const googleBroken = googleConns.find((c) => !c.ok);

  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const last = new Date(now.getFullYear(), now.getMonth(), 0);
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  const rows: Row[] = [
    {
      icon: CreditCard,
      title: "Payments (Stripe)", app: "stripe" as AppId,
      health: !stripeConfigured() ? "soon" : account?.chargesEnabled ? "on" : account ? "attention" : "off",
      text: account?.chargesEnabled ? "Clients can pay invoices, deposits and payment links by card." : account ? "Finish your Stripe account to take card payments." : "Take card payments for invoices and deposits.",
      href: `${base}/settings/payments`,
    },
    {
      icon: Globe,
      title: "Website",
      health: bp.site?.enabled ? "on" : "off",
      text: bp.site?.enabled ? "Live, with booking and a contact form." : bp.site ? "Built but not published yet." : "Made from your app in one click.",
      href: `${base}/website`,
    },
    ...(sc
      ? [{
          icon: CalendarDays,
          title: "Calendar",
          health: (googleBroken ? "attention" : googleOk.length ? "on" : "off") as Health,
          text: googleBroken ? `Google Calendar${googleBroken.email ? ` (${googleBroken.email})` : ""} needs connecting again.` : googleOk.length ? "Bookings go to Google Calendar, and busy times block booking." : "See bookings in Google, Apple or Outlook.",
          href: `${s}/calendar`,
        }]
      : []),
    {
      icon: Mail,
      title: "Email",
      health: resendClient() ? "on" : "attention",
      text: resendClient() ? `Messages go out as “${bp.business.name}”; replies come to you.` : "Email sending isn’t set up on this server yet.",
      href: `${base}/settings/email`,
    },
    {
      icon: MessageCircle,
      title: "WhatsApp & texts", app: "whatsapp" as AppId,
      health: !whatsappConfigured() ? "soon" : line?.status === "online" ? "on" : line?.lastError || line?.status === "offline" ? "attention" : "off",
      text: line?.status === "online" ? `Your business number ${line.phone ?? ""} is live.` : line?.lastError || line?.status === "offline" ? "Your business number is offline." : "A business number for reminders, confirmations and replies.",
      href: `${base}/settings/whatsapp`,
    },
    {
      icon: Megaphone,
      title: "Marketing",
      health: mcStatus && !mcStatus.ok ? "attention" : mcStatus?.ok || listed > 0 ? "on" : "off",
      text: mcStatus && !mcStatus.ok ? "Mailchimp needs connecting again." : "Google Business Profile, Instagram, Facebook, YouTube and Mailchimp.",
      href: `${s}/marketing`,
    },
    // Always listed, so nobody wonders where YouTube went: "Coming soon" until YOUTUBE_ENABLED is set for this environment.
    {
      icon: Video,
      title: "YouTube", app: "youtube" as AppId,
      health: (!youtube ? "soon" : ytStatus && (!ytStatus.ok || ytStatus.syncError) ? "attention" : ytStatus ? "on" : "off") as Health,
      text: ytStatus && !ytStatus.ok ? "Your channel needs connecting again." : ytStatus ? `${ytStatus.channel ?? "Your channel"}${ytStatus.newComments ? ` · ${ytStatus.newComments} new ${ytStatus.newComments === 1 ? "comment" : "comments"}` : ""}` : "Post videos, answer comments and see your stats.",
      href: `${s}/youtube`,
    },
    ...(farm
      ? [{
          icon: Tractor,
          title: "CNH FieldOps",
          health: (!cnhConfigured() ? "soon" : cnh && (!cnh.ok || cnh.syncError) ? "attention" : cnh ? "on" : "off") as Health,
          text: cnh && !cnh.ok ? "FieldOps needs connecting again." : cnh ? `Case IH and New Holland machines${cnh.account ? ` from ${cnh.account}` : ""}.` : "Bring your Case IH and New Holland machines and hours in.",
          href: `${s}/cnh`,
        }]
      : []),
    {
      icon: Bot,
      title: "AI apps",
      health: aiApps > 0 ? "on" : "off",
      text: aiApps > 0 ? `${aiApps} app${aiApps === 1 ? "" : "s"} can use your business.` : "Use your business from ChatGPT, Claude or Muse.",
      href: `${base}/settings/connections`,
    },
    {
      icon: Zap,
      title: "Zapier", app: "zapier" as AppId,
      health: zapierUsed ? "on" : "off",
      text: zapierUsed ? "Your Zaps are linked to this business." : zapierKeys.length ? "Key made. Finish connecting in Zapier." : "Send enquiries, bookings and records to thousands of other apps.",
      href: `${s}/zapier`,
    },
    ...(invoices
      ? [{
          icon: FileSpreadsheet,
          title: "Accounting",
          health: "off" as Health,
          text: "Last month’s sent invoices as a spreadsheet for QuickBooks, Xero or your accountant.",
          href: `${s}/export?from=${iso(first)}&to=${iso(last)}`,
          download: true,
        }]
      : []),
  ];

  const groups: { title: string; rows: Row[] }[] = [
    { title: "Needs attention", rows: rows.filter((r) => r.health === "attention") },
    { title: "Connected", rows: rows.filter((r) => r.health === "on") },
    { title: "Set up when you’re ready", rows: rows.filter((r) => r.health === "off" || r.health === "soon") },
  ].filter((g) => g.rows.length > 0);

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Integrations</h1>
      <p className="mb-5 mt-1 text-sm text-muted">What your business is connected to. Tap one to set it up or change it.</p>
      <div className="space-y-6">
        {groups.map((g) => (
          <section key={g.title}>
            <h2 className="mb-2 text-[13px] font-semibold text-muted">{g.title}</h2>
            <ul className="card divide-y divide-line-soft">
              {g.rows.map((r) => {
                const inner = (
                  <>
                    <AppIcon app={r.app} fallback={r.icon} />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{r.title}</span>
                        {r.health !== "off" && <span className={`${BADGE} ${PILL[r.health][1]}`}>{DOT}{PILL[r.health][0]}</span>}
                      </span>
                      <span className="block text-[13px] text-muted">{r.text}</span>
                    </span>
                    {r.download ? <span className="text-sm font-medium text-accent">Download</span> : <ChevronRight className="h-4 w-4 shrink-0 text-muted" />}
                  </>
                );
                const cls = "flex items-center gap-3 px-4 py-3 hover:bg-ground";
                return (
                  <li key={r.title} id={r.download ? "accounting" : undefined}>
                    {r.download ? <a href={r.href} className={cls}>{inner}</a> : <Link href={r.href} className={cls}>{inner}</Link>}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      <Link href={`${s}/all`} className="mt-6 flex items-center justify-between rounded-lg border border-line px-4 py-3 text-sm hover:bg-ground">
        <span><span className="font-semibold">All integrations</span><span className="block text-[13px] text-muted">QuickBooks, Square, Zapier and more. Ask for the ones you want.</span></span>
        <ChevronRight className="h-4 w-4 text-muted" />
      </Link>
    </div>
  );
}
