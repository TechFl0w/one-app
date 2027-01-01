import Link from "next/link";
import { Bell, Globe, History, Inbox, MailOpen, Megaphone, ShieldCheck, Zap } from "lucide-react";
import { ENQUIRY_TABLE, EQ, NEW_ENQUIRY } from "@/engine/enquiries";
import { Spool, TapeMeasure } from "@/components/brand/SewingIcons";
import { getAccount } from "@/server/payments";
import QRCode from "qrcode";
import { AppShell } from "@/components/shell/AppShell";
import { NewVersionNotice } from "@/components/shell/NewVersionNotice";
import { ShareBooking } from "@/components/booking/ShareBooking";
import { SetupRow, SideGroup, SideLink } from "@/components/shell/SideLinks";
import { ensureBookingPage } from "@/server/bookingPage";
import { forBrowser } from "@/server/clientBlueprint";
import { getBusinessContext } from "@/server/context";
import { myRole } from "@/server/settingsAccess";
import { planBanner } from "@/server/billing";
import { supabaseStore } from "@/server/store";
import { withComputed } from "@/engine/computed";
import { menuCounts } from "@/engine/menuCounts";
import { loadConversation } from "@/server/ownerChat";
import { sandboxComponent, sandboxCreate, sandboxGet, sandboxList, sandboxListMany, sandboxFileUrl, sandboxFileUrls, sandboxSendDocument, sandboxDocumentLink, sandboxInvoiceFromQuote, sandboxInvoiceWork, sandboxSearch, sandboxFreeTimes, sandboxBookTime, sandboxRemove, sandboxUpdate, sandboxUploadTarget, sandboxReadPlate, sandboxPositions, sandboxReorder, sandboxCheckInPlate, sandboxPortalLink, sandboxSendPortalLink } from "./sandbox-actions";

// The assistant's server actions run here: rebuilding pages from a design can take a few minutes.
export const maxDuration = 300;

/** An unread count on a menu link. */
const BADGE = (n: number) => <span className="ml-auto num rounded bg-accent px-1.5 text-[11px] font-medium leading-[18px] text-on-accent">{n}</span>;

export default async function BusinessLayout({ children, params }: LayoutProps<"/b/[businessId]">) {
  const { businessId } = await params;
  const { blueprint, businesses, supabase, userId } = await getBusinessContext(businessId);
  const unreadOf = (table: string, filter: (q: ReturnType<typeof countOf>) => ReturnType<typeof countOf>) => filter(countOf(table)).then((r) => r.count ?? 0);
  function countOf(table: string) {
    return supabase.from(table).select("id", { count: "exact", head: true }).eq("business_id", businessId);
  }
  // Things a new business still needs (shown as "Finish setup" at the foot of the menu until done).
  const takesMoney = blueprint.documents?.some((d) => d.kind === "invoice") || !!blueprint.scheduling?.deposit;
  // Everything the menu shows loads side by side: one wait instead of one per count.
  const [inboxUnread, waUnread, alerts, approvals, newEnquiries, counts, booking, account, conversation, plan, role] = await Promise.all([
    unreadOf("inbox_messages", (q) => q.is("read_at", null)),
    unreadOf("conversations", (q) => q.gt("unread", 0)),
    unreadOf("notifications", (q) => q.is("read_at", null)),
    unreadOf("agent_pending_actions", (q) => q.eq("origin", "mcp").eq("status", "pending")),
    // Website enquiries nobody has answered yet.
    supabase
      .rpc("aggregate_records", { p_business_id: businessId, p_table_id: ENQUIRY_TABLE, p_filters: [{ field: EQ.status, op: "eq", value: NEW_ENQUIRY, kind: "text" }], p_agg: "count" })
      .then((r) => Number(r.data ?? 0), () => 0),
    // A broken count never takes the app down.
    menuCounts(blueprint, withComputed(supabaseStore(supabase, businessId), blueprint)).catch(() => ({})),
    // Every business that takes online bookings has a public booking page (made on first visit).
    blueprint.scheduling ? ensureBookingPage(supabase, businessId, blueprint.business.name).catch(() => null) : null,
    // undefined: couldn't be read just now — then it isn't counted, so the badge doesn't jump around.
    takesMoney ? getAccount(supabase, businessId).catch(() => undefined) : null,
    // The chat panel opens on the owner's most recent chat.
    userId ? loadConversation(supabase, businessId, userId).catch(() => ({ id: null, title: null, transcript: [] })) : { id: null, title: null, transcript: [] },
    // The plan: a lapsed or failing plan, a stop date, or a trial in its last days.
    planBanner(businessId),
    myRole(businessId),
  ]);
  // Staff do the day-to-day work: no setup, website, automations, assistant or setup checklist.
  const staff = role === "staff";
  const unread = inboxUnread + waUnread;
  const bookingUrl = booking?.enabled ? `${(process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")}/book/${booking.slug}` : null;
  const qrSvg = bookingUrl ? await QRCode.toString(bookingUrl, { type: "svg", margin: 1, color: { dark: "#1f1b14", light: "#ffffff" } }) : "";
  const todo = [takesMoney && account !== undefined && !account?.chargesEnabled, !blueprint.site && !blueprint.scheduling].filter(Boolean).length;
  const { id: chatId, title: chatName, transcript } = conversation;
  const planNotice = plan.notice;
  const base = `/b/${businessId}`;
  return (
    <AppShell
      sandbox={{
        list: sandboxList.bind(null, businessId),
        listMany: sandboxListMany.bind(null, businessId),
        get: sandboxGet.bind(null, businessId),
        create: sandboxCreate.bind(null, businessId),
        update: sandboxUpdate.bind(null, businessId),
        remove: sandboxRemove.bind(null, businessId),
        uploadTarget: sandboxUploadTarget.bind(null, businessId),
        readPlate: sandboxReadPlate.bind(null, businessId),
        positions: sandboxPositions.bind(null, businessId),
        reorder: sandboxReorder.bind(null, businessId),
        checkInPlate: sandboxCheckInPlate.bind(null, businessId),
        portalLink: sandboxPortalLink.bind(null, businessId),
        sendPortalLink: sandboxSendPortalLink.bind(null, businessId),
        fileUrl: sandboxFileUrl.bind(null, businessId),
        fileUrls: sandboxFileUrls.bind(null, businessId),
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
      mode={{ kind: "server", businessId, staff }}
      chat={!staff}
      counts={counts}
      basePath={`/b/${businessId}`}
      businesses={businesses}
      transcript={transcript}
      chatId={chatId}
      chatTitle={chatName}
      sideBottom={<SideLink href={`${base}/settings`} icon={<Spool className="h-4 w-4 shrink-0" />}>Settings</SideLink>}
      sideSetup={staff ? undefined : <SetupRow href={`${base}/welcome`} left={todo} />}
      footer={
        <div className="space-y-2">
          <SideGroup label="Messages">
            <SideLink href={`${base}/inbox`} icon={<Inbox className="h-4 w-4 shrink-0" />} badge={unread > 0 && BADGE(unread)}>Inbox</SideLink>
            <SideLink href={`${base}/enquiries`} icon={<MailOpen className="h-4 w-4 shrink-0" />} badge={newEnquiries > 0 && BADGE(newEnquiries)}>Enquiries</SideLink>
            <SideLink href={`${base}/notifications`} icon={<Bell className="h-4 w-4 shrink-0" />} badge={(alerts ?? 0) > 0 && BADGE(alerts)}>Notifications</SideLink>
            {(approvals ?? 0) > 0 && (
              <SideLink href={`${base}/approvals`} icon={<ShieldCheck className="h-4 w-4 shrink-0" />} badge={BADGE(approvals)}>Approvals</SideLink>
            )}
          </SideGroup>
          {staff ? (
            bookingUrl && (
              <SideGroup label="Online">
                <ShareBooking url={bookingUrl} qrSvg={qrSvg} business={blueprint.business.name} accent={blueprint.theme?.colors?.accent} />
              </SideGroup>
            )
          ) : (
          <>
          <SideGroup label="Online">
            <SideLink href={`${base}/website`} icon={<Globe className="h-4 w-4 shrink-0" />}>Website</SideLink>
            <SideLink
              href={`${base}/landing-pages`}
              icon={<Megaphone className="h-4 w-4 shrink-0" />}
              badge={(blueprint.site?.pages?.length ?? 0) > 0 && <span className="ml-auto num text-[11px] text-faint">{blueprint.site!.pages!.length}</span>}
            >
              Landing pages
            </SideLink>
            {bookingUrl && <ShareBooking url={bookingUrl} qrSvg={qrSvg} business={blueprint.business.name} accent={blueprint.theme?.colors?.accent} />}
            {blueprint.site && <SideLink href={`${base}/analytics`} icon={<TapeMeasure className="h-4 w-4 shrink-0" />}>Analytics</SideLink>}
          </SideGroup>
          <SideGroup label="Tools">
            <SideLink href={`${base}/automations`} icon={<Zap className="h-4 w-4 shrink-0" />}>Automations</SideLink>
            <SideLink href={`${base}/activity`} icon={<History className="h-4 w-4 shrink-0" />}>Activity</SideLink>
          </SideGroup>
          </>
          )}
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
      <NewVersionNotice />
    </AppShell>
  );
}
