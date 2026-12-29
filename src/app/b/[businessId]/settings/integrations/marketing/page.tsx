import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getBusinessContext } from "@/server/context";
import { tenantDb } from "@/lib/supabase/tenant";
import { mailchimpConfigured, contactSource } from "@/integrations/mailchimp";
import { audiences as mailchimpAudiences, getStatus as mailchimpStatus } from "@/server/mailchimp";
import { MailchimpCard } from "@/components/settings/MailchimpCard";
import { ListingGuides } from "@/components/settings/ListingGuides";
import { listingProgress } from "@/integrations/listings";
import { bookingPageUrl, ensureBookingPage } from "@/server/bookingPage";
import { addMarketingConsentField, chooseMailchimpAudience, disconnectFacebookPageAccount, disconnectInstagramAccount, disconnectMailchimp, saveReviewLink, setListingDone, setMailchimpMode, syncMailchimpNow } from "../../../marketing-actions";
import { keepStaffOut } from "@/server/settingsAccess";
import { instagramLoginConfigured } from "@/integrations/metaLogin";
import { instagramStatus } from "@/server/instagram";
import { InstagramConnectCard } from "@/components/settings/InstagramConnectCard";
import { pageLoginConfigured } from "@/integrations/metaPages";
import { facebookPageStatus } from "@/server/facebookPage";
import { FacebookPageCard } from "@/components/settings/FacebookPageCard";
import { youtubeConfigured } from "@/integrations/youtube";
import { youtubeStatus } from "@/server/youtube";
import { YoutubeCard } from "@/components/settings/YoutubeCard";
import { disconnectYoutubeChannel, syncYoutube } from "../../../youtube-actions";

/** Getting found and staying in touch: Google Business Profile, Instagram, Facebook, YouTube, Mailchimp. */
export default async function MarketingIntegrationsPage({ params, searchParams }: PageProps<"/b/[businessId]/settings/integrations/marketing">) {
  const { businessId } = await params;
  await keepStaffOut(businessId);
  const sp = await searchParams;
  const mailchimpMsg = typeof sp.mailchimp === "string" ? sp.mailchimp : undefined;
  const instagramMsg = typeof sp.instagram === "string" ? sp.instagram : undefined;
  const facebookMsg = typeof sp.facebook === "string" ? sp.facebook : undefined;
  const { supabase, blueprint: bp, userId } = await getBusinessContext(businessId);
  const base = `/b/${businessId}`;
  const { data: me } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId ?? "").maybeSingle();
  const canManage = !!me && ["owner", "admin"].includes(me.role as string);
  const admin = tenantDb(businessId);
  const mailchimp = mailchimpConfigured();
  const mcStatus = mailchimp ? await mailchimpStatus(admin, businessId).catch(() => null) : null;
  const mcAudiences = mcStatus?.ok && canManage ? await mailchimpAudiences(admin, businessId) : [];
  const contacts = contactSource(bp);
  const consentLabel = contacts?.consent ? bp.tables.find((t) => t.id === contacts.table)?.fields.find((f) => f.id === contacts.consent)?.label ?? null : null;
  const bookingPage = bp.scheduling ? await ensureBookingPage(supabase, businessId, bp.business.name).catch(() => null) : null;
  const listings = listingProgress(bp);
  const instagram = instagramLoginConfigured();
  const igStatus = instagram ? await instagramStatus(admin, businessId).catch(() => null) : null;
  const facebook = pageLoginConfigured();
  const fbStatus = facebook ? await facebookPageStatus(admin, businessId).catch(() => null) : null;
  // YouTube sits with the other social accounts; it also keeps its own page (Settings › Integrations › YouTube).
  const youtube = youtubeConfigured();
  const ytStatus = youtube ? await youtubeStatus(admin, businessId).catch(() => null) : null;

  return (
    <div className="mx-auto max-w-2xl">
      <Link href={`${base}/settings/integrations`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Integrations
      </Link>
      <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Marketing</h1>
      <p className="mb-5 mt-1 text-sm text-muted">Get found on Google, post to Instagram, Facebook and YouTube, and keep your mailing list up to date.</p>
      <div className="grid gap-3">
        <ListingGuides
          bookingUrl={bookingPage ? bookingPageUrl(bookingPage.slug) : null}
          bookingSettingsHref={`${base}/settings/booking`}
          reviewUrl={bp.business.reviewUrl ?? null}
          listings={{ google: listings.google.bookingLink }}
          canManage={canManage}
          setDone={setListingDone.bind(null, businessId)}
          saveReview={saveReviewLink.bind(null, businessId)}
        />
        <InstagramConnectCard
          configured={instagram}
          canManage={canManage}
          connectHref={`/api/integrations/meta/start?business=${businessId}`}
          statsHref={`${base}/instagram`}
          postHref={`${base}/post`}
          status={igStatus}
          msg={instagramMsg}
          disconnect={disconnectInstagramAccount.bind(null, businessId)}
        />
        <FacebookPageCard
          configured={facebook}
          canManage={canManage}
          connectHref={`/api/integrations/meta/page/start?business=${businessId}`}
          statsHref={`${base}/facebook`}
          postHref={`${base}/post`}
          status={fbStatus}
          msg={facebookMsg}
          disconnect={disconnectFacebookPageAccount.bind(null, businessId)}
        />
        <YoutubeCard
          configured={youtube}
          canManage={canManage}
          connectHref={`/api/integrations/youtube/start?business=${businessId}`}
          inboxHref={`${base}/youtube`}
          status={ytStatus}
          timezone={bp.business.timezone}
          syncNow={syncYoutube.bind(null, businessId)}
          disconnect={disconnectYoutubeChannel.bind(null, businessId)}
        />
        <MailchimpCard
          configured={mailchimp}
          canManage={canManage}
          connectHref={`/api/integrations/mailchimp/start?business=${businessId}`}
          status={mcStatus}
          audiences={mcAudiences}
          source={contacts ? { label: contacts.label, consentLabel } : null}
          timezone={bp.business.timezone}
          msg={mailchimpMsg}
          chooseAudience={chooseMailchimpAudience.bind(null, businessId)}
          setMode={setMailchimpMode.bind(null, businessId)}
          syncNow={syncMailchimpNow.bind(null, businessId)}
          disconnect={disconnectMailchimp.bind(null, businessId)}
          addConsentField={addMarketingConsentField.bind(null, businessId)}
        />
      </div>
    </div>
  );
}
