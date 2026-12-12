import Link from "next/link";
import { ExternalLink, Video } from "lucide-react";
import { getBusinessContext } from "@/server/context";
import { tenantDb } from "@/lib/supabase/tenant";
import { formatDateTime } from "@/components/blocks/format";
import { commentUrl, youtubeConfigured } from "@/integrations/youtube";
import { listComments, listPosts, youtubeStats, youtubeStatus } from "@/server/youtube";
import { cancelYoutubeUpload, hideYoutubeComment, markYoutubeCommentDone, replyToYoutubeComment } from "../youtube-actions";

const UPLOAD: Record<string, string> = { queued: "Waiting", uploading: "Uploading", uploaded: "On YouTube", failed: "Didn’t upload" };
const n = (v: number | null | undefined) => (v === null || v === undefined ? "–" : v.toLocaleString("en-CA"));

/** The channel at a glance: last week's numbers, new comments to answer, and videos on their way up. */
export default async function YoutubePage({ params, searchParams }: PageProps<"/b/[businessId]/youtube">) {
  const { businessId } = await params;
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error.slice(0, 300) : null;
  const { supabase, blueprint, userId } = await getBusinessContext(businessId);
  const base = `/b/${businessId}`;
  const ctx = { timezone: blueprint.business.timezone };
  const { data: me } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId ?? "").maybeSingle();
  const canManage = !!me && ["owner", "admin"].includes(me.role as string);

  const header = (
    <div className="mb-5 flex items-center gap-2.5">
      <Video className="h-5 w-5 text-accent" />
      <h1 className="flex-1 text-[22px] font-semibold tracking-[-0.02em]">YouTube</h1>
      <Link href={`${base}/settings/integrations#youtube`} className="btn-ghost px-3 py-1.5 text-sm">Settings</Link>
    </div>
  );
  const empty = (text: string) => (
    <div className="mx-auto max-w-3xl">
      {header}
      <div className="rounded-lg border border-dashed border-line p-10 text-center text-sm text-muted">{text}</div>
    </div>
  );
  if (!canManage) return empty("Only owners and admins can see the YouTube channel here.");
  if (!youtubeConfigured()) return empty("YouTube isn’t switched on for this app yet.");

  const db = tenantDb(businessId);
  const status = await youtubeStatus(db, businessId);
  if (!status) return empty("Connect your channel in Settings › Integrations to see comments and stats here.");
  const [stats, comments, posts] = await Promise.all([
    youtubeStats(db, businessId, 7).catch(() => null),
    listComments(db, businessId, { status: "new", limit: 50 }),
    listPosts(db, businessId, 10),
  ]);
  const week = stats?.days ?? [];
  const sum = (k: "views" | "watchMinutes" | "subscribersGained" | "subscribersLost") => week.reduce((t, d) => t + d[k], 0);
  const tiles = [
    { label: "Subscribers", value: n(stats?.subscribers) },
    { label: "Views, last 7 days", value: week.length ? n(sum("views")) : "–" },
    { label: "Hours watched, last 7 days", value: week.length ? n(Math.round(sum("watchMinutes") / 60)) : "–" },
    { label: "New subscribers, last 7 days", value: week.length ? n(sum("subscribersGained") - sum("subscribersLost")) : "–" },
  ];
  const top = [...(stats?.videos ?? [])].sort((a, b) => b.views - a.views).slice(0, 5);

  return (
    <div className="mx-auto max-w-3xl">
      {header}
      <p className="-mt-3 mb-5 text-sm text-muted">
        {status.channel ?? "Your channel"}{status.handle ? ` (${status.handle})` : ""}
        {status.commentsSyncedAt ? ` · comments checked ${formatDateTime(status.commentsSyncedAt, ctx)}` : " · comments come in within a few minutes"}
      </p>
      {!status.ok && <p role="alert" className="mb-4 rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800">{status.error ?? "YouTube access was removed."} <Link href={`${base}/settings/integrations#youtube`} className="underline">Connect again</Link></p>}
      {error && <p role="alert" className="mb-4 rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800">{error}</p>}

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="card p-3">
            <p className="text-xs text-muted">{t.label}</p>
            <p className="num mt-1 text-lg font-semibold">{t.value}</p>
          </div>
        ))}
      </div>

      <h2 className="mb-3 text-[15px] font-semibold">New comments {comments.length > 0 && <span className="text-muted">({comments.length})</span>}</h2>
      {comments.length === 0 ? (
        <div className="mb-6 rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">No new comments. You’re all caught up.</div>
      ) : (
        <ol className="card mb-6 divide-y divide-line-soft">
          {comments.map((c) => (
            <li key={c.id} className="px-4 py-3">
              <p className="text-xs text-muted">
                <span className="font-medium text-ink">{c.author_name ?? "Someone"}</span>
                {c.video_title ? ` on “${c.video_title}”` : ""}
                {c.published_at ? ` · ${formatDateTime(c.published_at, ctx)}` : ""}
              </p>
              <p className="mt-1 whitespace-pre-line text-sm">{c.body}</p>
              <form action={replyToYoutubeComment.bind(null, businessId, c.id)} className="mt-2 flex gap-2">
                <input name="text" required maxLength={10000} placeholder="Write a reply as your channel" aria-label={`Reply to ${c.author_name ?? "this comment"}`} className="min-w-0 flex-1 rounded-md border border-line bg-card px-3 py-1.5 text-sm placeholder:text-faint" />
                <button className="btn-primary px-3 py-1.5 text-sm">Reply</button>
              </form>
              <div className="mt-2 flex flex-wrap gap-2">
                <form action={markYoutubeCommentDone.bind(null, businessId, c.id)}><button className="btn-ghost px-2.5 py-1 text-xs">Done, no reply</button></form>
                <form action={hideYoutubeComment.bind(null, businessId, c.id)}><button className="btn-ghost px-2.5 py-1 text-xs" title="Hidden comments wait in YouTube Studio, where you can approve them again">Hide from viewers</button></form>
                {c.video_id && <a href={commentUrl(c.video_id, c.external_id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-1 text-xs text-accent hover:underline">On YouTube <ExternalLink className="h-3 w-3" /></a>}
              </div>
            </li>
          ))}
        </ol>
      )}

      {posts.length > 0 && (
        <>
          <h2 className="mb-3 text-[15px] font-semibold">Uploads</h2>
          <ul className="card mb-6 divide-y divide-line-soft">
            {posts.map((p) => {
              const pct = p.file_size > 0 ? Math.min(100, Math.round((p.uploaded_bytes / p.file_size) * 100)) : 0;
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{p.title}</span>
                    <span className={`block text-xs ${p.status === "failed" ? "text-red-700" : "text-muted"}`}>
                      {UPLOAD[p.status] ?? p.status}
                      {p.status === "uploading" ? ` · ${pct}%` : ""}
                      {p.publish_at ? ` · goes public ${formatDateTime(p.publish_at, ctx)}` : ` · ${p.privacy}`}
                      {p.error ? ` · ${p.error}` : ""}
                    </span>
                  </span>
                  {p.external_url && <a href={p.external_url} target="_blank" rel="noreferrer" className="btn-ghost inline-flex items-center gap-1 px-3 py-1.5 text-xs">Open <ExternalLink className="h-3 w-3" /></a>}
                  {(p.status === "queued" || p.status === "uploading") && (
                    <form action={cancelYoutubeUpload.bind(null, businessId, p.id)}><button className="btn-ghost px-3 py-1.5 text-xs">Cancel</button></form>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {top.length > 0 && (
        <>
          <h2 className="mb-3 text-[15px] font-semibold">Your newest videos, most watched first</h2>
          <ul className="card divide-y divide-line-soft">
            {top.map((v) => (
              <li key={v.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <a href={v.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:underline">{v.title ?? v.id}</a>
                <span className="num text-xs text-muted">{n(v.views)} views · {n(v.likes)} likes · {n(v.comments)} comments</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-4 text-xs text-muted">The assistant can also post a video from a record, answer comments and sum up your stats. It asks you before anything goes public.</p>
    </div>
  );
}
