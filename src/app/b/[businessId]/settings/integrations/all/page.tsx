import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getBusinessContext } from "@/server/context";
import { googleConfigured } from "@/integrations/googleCalendar";
import { mailchimpConfigured } from "@/integrations/mailchimp";
import { youtubeConfigured } from "@/integrations/youtube";
import { IntegrationCatalog, type CatalogItem } from "@/components/settings/IntegrationCatalog";
import { keepStaffOut } from "@/server/settingsAccess";

/** Everything Tailor Waves can connect to, ready or not; owners ask for the ones that aren't. */
export default async function AllIntegrationsPage({ params }: PageProps<"/b/[businessId]/settings/integrations/all">) {
  const { businessId } = await params;
  await keepStaffOut(businessId);
  const { supabase, blueprint: bp } = await getBusinessContext(businessId);
  const base = `/b/${businessId}`;
  const s = `${base}/settings/integrations`;
  const invoices = bp.documents?.some((d) => d.kind === "invoice");

  async function requestIntegration(id: string) {
    "use server";
    if (!/^[a-z0-9_]{2,40}$/.test(id)) return;
    const { supabase: db, userId } = await getBusinessContext(businessId);
    await db.from("integration_requests").upsert({ business_id: businessId, integration: id, requested_by: userId ?? null }, { onConflict: "business_id,integration", ignoreDuplicates: true });
  }
  const { data: asked } = await supabase.from("integration_requests").select("integration").eq("business_id", businessId);
  const wanted = new Set((asked ?? []).map((r) => r.integration as string));
  const catalog: CatalogItem[] = [
    { id: "stripe", name: "Stripe", category: "Payments", text: "Card payments for invoices, deposits and payment links.", href: `${base}/settings/payments` },
    { id: "square", name: "Square", category: "Payments", text: "Take payments and bring in your Square bookings and clients." },
    { id: "google_calendar", name: "Google Calendar", category: "Calendar", text: "Two-way: bookings in your calendar, your own events block booking times.", ...(googleConfigured() ? { href: `${s}/calendar` } : {}) },
    { id: "outlook_calendar", name: "Outlook Calendar", category: "Calendar", text: "Two-way sync with Outlook and Microsoft 365." },
    { id: "calendar_feed", app: "apple", name: "Apple / any calendar", category: "Calendar", text: "Subscribe to your bookings from any calendar app.", href: `${s}/calendar` },
    { id: "whatsapp", name: "WhatsApp", category: "Messages", text: "Reminders, confirmations and replies on your business number.", href: `${base}/settings/whatsapp` },
    { id: "sms", name: "Text messages (SMS)", category: "Messages", text: "Texts from your business number.", href: `${base}/settings/whatsapp` },
    { id: "email", name: "Email", category: "Messages", text: "Confirmations and reminders by email; replies come to you.", href: `${base}/settings/email` },
    { id: "email_domain", name: "Your own email domain", category: "Messages", text: "Send as bookings@yourbusiness.com.", href: `${base}/settings/email` },
    { id: "quickbooks", name: "QuickBooks", category: "Accounting", text: "Invoices, payments and clients sent to QuickBooks Online." },
    { id: "xero", name: "Xero", category: "Accounting", text: "Invoices, payments and clients sent to Xero." },
    { id: "accounting_csv", name: "Spreadsheet export", category: "Accounting", text: "Sent invoices as a spreadsheet for your accountant.", ...(invoices ? { href: `${s}#accounting` } : {}) },
    { id: "google_business", app: "google", name: "Google Business Profile", category: "Marketing", text: "A Book button on Google Maps and Search, and review requests.", href: `${s}/marketing#google-business`, action: "Set up" },
    { id: "instagram", app: "instagram", name: "Instagram", category: "Marketing", text: "Post updates and see how your posts, Reels and stories do.", href: `${s}/marketing#instagram-connect`, action: "Set up" },
    { id: "facebook", app: "facebook", name: "Facebook Page", category: "Marketing", text: "Post updates to your Page and see how your posts do.", href: `${s}/marketing#facebook-connect`, action: "Set up" },
    { id: "youtube", name: "YouTube", category: "Marketing", text: "Post videos, answer comments and see your channel’s stats.", ...(youtubeConfigured() ? { href: `${s}/youtube` } : {}) },
    { id: "mailchimp", name: "Mailchimp", category: "Marketing", text: "Keep your mailing list in step with your clients.", ...(mailchimpConfigured() ? { href: `${s}/marketing#mailchimp` } : {}) },
    { id: "zapier", name: "Zapier", category: "Automation", text: "Connect thousands of other apps with no code.", href: `${s}/zapier` },
    { id: "make", name: "Make", category: "Automation", text: "Connect other apps with visual scenarios." },
    { id: "webhooks", name: "API & webhooks", category: "Automation", text: "Your own code and services, with API keys.", href: `${base}/settings/code` },
    { id: "ai_apps", name: "ChatGPT, Claude, Muse…", category: "Automation", text: "Run your business from your AI app, on your computer or phone.", href: `${base}/settings/connections` },
    { id: "google_drive", name: "Google Drive / Dropbox", category: "Files", text: "Save documents and photos to your own drive." },
  ].map((c) => ({ ...c, requested: wanted.has(c.id) }));

  return (
    <div className="mx-auto max-w-3xl">
      <Link href={s} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Integrations
      </Link>
      <h1 className="text-[22px] font-semibold tracking-[-0.02em]">All integrations</h1>
      <p className="mb-5 mt-1 text-sm text-muted">Connect what’s ready. For the rest, tap “I want this” and we build the most-asked first.</p>
      <IntegrationCatalog items={catalog} request={requestIntegration} />
    </div>
  );
}
