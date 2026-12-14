import Link from "next/link";
import { Bell, Globe, History, Inbox, Megaphone, Plug, ShieldCheck, Zap } from "lucide-react";
import { Spool, TapeMeasure } from "@/components/brand/SewingIcons";
import { getAccount } from "@/server/payments";
import QRCode from "qrcode";
import { AppShell } from "@/components/shell/AppShell";
import { ShareBooking } from "@/components/booking/ShareBooking";
import { ensureBookingPage } from "@/server/bookingPage";
import { forBrowser } from "@/server/clientBlueprint";
import { getBusinessContext } from "@/server/context";
import { planBanner } from "@/server/billing";
import { supabaseStore } from "@/server/store";
import { withComputed } from "@/engine/computed";
import { menuCounts } from "@/engine/menuCounts";
import { loadConversation } from "@/server/ownerChat";
import { sandboxComponent, sandboxCreate, sandboxGet, sandboxList, sandboxFileUrl, sandboxSendDocument, sandboxDocumentLink, sandboxInvoiceFromQuote, sandboxInvoiceWork, sandboxSearch, sandboxFreeTimes, sandboxBookTime, sandboxRemove, sandboxUpdate, sandboxUploadTarget } from "./sandbox-actions";

// The assistant's server actions run here: rebuilding pages from a design can take a few minutes.
export const maxDuration = 300;

export default async function BusinessLayout({ children, params }: LayoutProps<"/b/[businessId]">) {
  const { businessId } = await params;
  const { blueprint, businesses, supabase, userId } = await getBusinessContext(businessId);
  const { count } = await supabase
    .from("inbox_messages")
    .select("id", { count: "exact", head: true })
    .eq("business_id", businessId)
    .is("read_at", null);
  const { count: waCount } = await supabase
    .from("conversations")
    .select("id", { count: "exact", head: true })
    .eq("business_id", businessId)
    .gt("unread", 0);
  const unread = (count ?? 0) + (waCount ?? 0);
  const { count: alerts } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("business_id", businessId)
    .is("read_at", null);
  const { count: approvals } = await supabase
    .from("agent_pending_actions")
    .select("id", { count: "exact", head: true })
    .eq("business_id", businessId)
    .eq("origin", "mcp")
    .eq("status", "pending");
  // A broken count never takes the app down.
  const counts = await menuCounts(blueprint, withComputed(supabaseStore(supabase, businessId), blueprint)).catch(() => ({}));
  // Every business that takes online bookings has a public booking page (made on first visit).
  const booking = blueprint.scheduling ? await ensureBookingPage(supabase, businessId, blueprint.business.name).catch(() => null) : null;
  const bookingUrl = booking?.enabled ? `${(process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")}/book/${booking.slug}` : null;
  const qrSvg = bookingUrl ? await QRCode.toString(bookingUrl, { type: "svg", margin: 1, color: { dark: "#1f1b14", light: "#ffffff" } }) : "";
  // Things a new business still needs (shown as "Finish setting up" until done).
  const takesMoney = blueprint.documents?.some((d) => d.kind === "invoice") || !!blueprint.scheduling?.deposit;
  // undefined: couldn't be read just now — then it isn't counted, so the badge doesn't jump around.
  const account = takesMoney ? await getAccount(supabase, businessId).catch(() => undefined) : null;
  const todo = [takesMoney && account !== undefined && !account?.chargesEnabled, !blueprint.site && !blueprint.scheduling].filter(Boolean).length;
  // The chat panel opens on the owner's most recent chat.
  const { id: chatId, transcript } = userId ? await loadConversation(supabase, businessId, userId).catch(() => ({ id: null, transcript: [] })) : { id: null, transcript: [] };
  // The plan: a lapsed or failing plan, a stop date, or a trial in its last days.
  const plan = await planBanner(businessId);
  const planNotice = plan.notice;
  return (
    <AppShell
      sandbox={{
        list: sandboxList.bind(null, businessId),
        get: sandboxGet.bind(null, businessId),
        create: sandboxCreate.bind(null, businessId),
        update: sandboxUpdate.bind(null, businessId),
        remove: sandboxRemove.bind(null, businessId),
        uploadTarget: sandboxUploadTarget.bind(null, businessId),
        fileUrl: sandboxFileUrl.bind(null, businessId),
        sendDocument: sandboxSendDocument.bind(null, businessId),
        documentLink: sandboxDocumentLink.bind(null, businessId),
        invoiceFromQuote: sandboxInvoiceFromQuote.bind(null, businessId),
            invoiceWork: sandboxInvoiceWork.bind(null, businessId),
        search: sandboxSearch.bind(null, businessId),
        freeTimes: sandboxFreeTimes.bind(null, businessId),
        bookTime: sandboxBookTime.bind(null, businessId),
        loadComponent: sandboxComponent.bind(null, businessId),
      }}
      blueprint={forBrowser(blueprint)}
      mode={{ kind: "server", businessId }}
      counts={counts}
      basePath={`/b/${businessId}`}
      businesses={businesses}
      transcript={transcript}
      chatId={chatId}
      footer={
        <div className="space-y-px">
          <Link href={`/b/${businessId}/inbox`} className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-muted hover:bg-ink/[0.04] hover:text-ink">
            <Inbox className="h-4 w-4" /> Inbox
            {unread > 0 && <span className="ml-auto num rounded bg-accent px-1.5 text-[11px] font-medium leading-[18px] text-on-accent">{unread}</span>}
          </Link>
          <Link href={`/b/${businessId}/notifications`} className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-muted hover:bg-ink/[0.04] hover:text-ink">
            <Bell className="h-4 w-4" /> Notifications
            {(alerts ?? 0) > 0 && <span className="ml-auto num rounded bg-accent px-1.5 text-[11px] font-medium leading-[18px] text-on-accent">{alerts}</span>}
          </Link>
          {(approvals ?? 0) > 0 && (
            <Link href={`/b/${businessId}/approvals`} className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-muted hover:bg-ink/[0.04] hover:text-ink">
              <ShieldCheck className="h-4 w-4" /> Approvals
              <span className="ml-auto num rounded bg-accent px-1.5 text-[11px] font-medium leading-[18px] text-on-accent">{approvals}</span>
            </Link>
          )}
          {todo > 0 && (
            <Link href={`/b/${businessId}/welcome`} className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-muted hover:bg-ink/[0.04] hover:text-ink">
              <Plug className="h-4 w-4" /> Finish setting up
              <span className="ml-auto num rounded bg-amber-100 px-1.5 text-[11px] font-medium leading-[18px] text-amber-900">{todo}</span>
            </Link>
          )}
          {bookingUrl && <ShareBooking url={bookingUrl} qrSvg={qrSvg} business={blueprint.business.name} accent={blueprint.theme?.colors?.accent} />}
          <Link href={`/b/${businessId}/website`} className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-muted hover:bg-ink/[0.04] hover:text-ink">
            <Globe className="h-4 w-4" /> Website
          </Link>
          <Link href={`/b/${businessId}/landing-pages`} className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-muted hover:bg-ink/[0.04] hover:text-ink">
            <Megaphone className="h-4 w-4" /> Landing pages
            {(blueprint.site?.pages?.length ?? 0) > 0 && <span className="ml-auto num text-[11px] text-faint">{blueprint.site!.pages!.length}</span>}
          </Link>
          {blueprint.site && (
            <Link href={`/b/${businessId}/analytics`} className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-muted hover:bg-ink/[0.04] hover:text-ink">
              <TapeMeasure className="h-4 w-4" /> Analytics
            </Link>
          )}
          <Link href={`/b/${businessId}/automations`} className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-muted hover:bg-ink/[0.04] hover:text-ink">
            <Zap className="h-4 w-4" /> Automations
          </Link>
          <Link href={`/b/${businessId}/activity`} className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-muted hover:bg-ink/[0.04] hover:text-ink">
            <History className="h-4 w-4" /> Activity
          </Link>
          <Link href={`/b/${businessId}/settings`} className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-muted hover:bg-ink/[0.04] hover:text-ink">
            <Spool className="h-4 w-4" /> Settings
          </Link>
        </div>
      }
    >
      {planNotice && (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-card px-4 py-2.5 text-sm">
          <span className={`font-medium ${plan.readOnly ? "text-bad" : "text-warn"}`}>{plan.readOnly ? "Read-only" : plan.standing === "trial" ? "Trial" : "Billing"}</span>
          <span className="flex-1">{planNotice}</span>
          <Link href={`/b/${businessId}/settings/billing`} className="font-medium text-accent hover:underline">
            {plan.readOnly ? "Choose a plan" : "Billing"}
          </Link>
        </div>
      )}
      {children}
    </AppShell>
  );
}
