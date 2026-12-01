import Link from "next/link";
import { getBusinessContext } from "@/server/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { PROVIDERS, socialConfigured } from "@/integrations/social";
import { listAccounts, listPosts, statsFor } from "@/server/social";
import { bookingPageUrl } from "@/server/bookingPage";
import { Composer } from "@/components/social/Composer";
import { PostList } from "@/components/social/PostList";
import { StatsView } from "@/components/social/StatsView";
import { cancelSocialPost, createSocialPost, refreshSocialStats, retrySocialPost, socialMediaTarget } from "../social-actions";

/** Social: post to every connected account at once, see how each post went, and each account's numbers. */
export default async function SocialPage({ params, searchParams }: PageProps<"/b/[businessId]/social">) {
  const { businessId } = await params;
  const tab = (await searchParams).tab === "stats" ? "stats" : "posts";
  const { supabase, blueprint: bp, userId } = await getBusinessContext(businessId);
  const admin = createAdminClient();
  const [accounts, posts, stats, me, booking] = await Promise.all([
    listAccounts(admin, businessId),
    listPosts(admin, businessId),
    statsFor(admin, businessId),
    supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId ?? "").maybeSingle(),
    supabase.from("booking_pages").select("slug, enabled").eq("business_id", businessId).maybeSingle(),
  ]);
  const canManage = !!me.data && ["owner", "admin"].includes(me.data.role as string);
  const bookingUrl = booking.data?.enabled ? bookingPageUrl(booking.data.slug as string) : null;
  const base = `/b/${businessId}/social`;
  const cls = (on: boolean) => `-mb-px border-b-2 py-2.5 text-sm font-medium transition-colors ${on ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"}`;

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Social</h1>
          <p className="mt-1 text-sm text-muted">Post to Google, Instagram, Facebook, TikTok and LinkedIn at once, and see how they’re doing.</p>
        </div>
        {canManage && accounts.length > 0 && (
          <Composer
            accounts={accounts.map((a) => ({ id: a.id, provider: a.provider, name: a.name, pictureUrl: a.pictureUrl, ok: a.ok, limits: PROVIDERS[a.provider].limits }))}
            bookingUrl={bookingUrl}
            upload={socialMediaTarget.bind(null, businessId)}
            create={createSocialPost.bind(null, businessId)}
          />
        )}
      </div>

      {accounts.length === 0 ? (
        <div className="card p-8 text-center">
          <p className="text-sm font-semibold">No accounts connected yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">
            {socialConfigured() ? "Connect your Google Business Profile, Instagram, Facebook Page, TikTok or LinkedIn — you sign in once, then post and see stats from here." : "Social accounts aren’t switched on for this app yet."}
          </p>
          {socialConfigured() && canManage && <Link href={`/b/${businessId}/settings/integrations#social`} className="btn-primary mt-4 inline-flex px-3 py-1.5 text-sm">Connect accounts</Link>}
        </div>
      ) : (
        <>
          <nav className="mb-4 flex gap-5 border-b border-line" aria-label="Social">
            <Link href={base} className={cls(tab === "posts")} aria-current={tab === "posts" ? "page" : undefined}>Posts</Link>
            <Link href={`${base}?tab=stats`} className={cls(tab === "stats")} aria-current={tab === "stats" ? "page" : undefined}>Stats</Link>
            <Link href={`/b/${businessId}/settings/integrations#social`} className={cls(false)}>Accounts</Link>
          </nav>
          {tab === "posts" ? (
            <PostList
              posts={posts}
              accounts={accounts.map((a) => ({ id: a.id, provider: a.provider, name: a.name, pictureUrl: a.pictureUrl }))}
              timezone={bp.business.timezone}
              canManage={canManage}
              retry={retrySocialPost.bind(null, businessId)}
              cancel={cancelSocialPost.bind(null, businessId)}
            />
          ) : (
            <StatsView accounts={accounts} stats={stats} timezone={bp.business.timezone} canManage={canManage} refresh={refreshSocialStats.bind(null, businessId)} />
          )}
        </>
      )}
    </div>
  );
}
