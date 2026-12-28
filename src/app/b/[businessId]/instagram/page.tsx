import Link from "next/link";
import { ExternalLink, MessageCircle } from "lucide-react";
import { getBusinessContext } from "@/server/context";
import { tenantDb } from "@/lib/supabase/tenant";
import { formatDateTime } from "@/components/blocks/format";
import { instagramLoginConfigured } from "@/integrations/metaLogin";
import { instagramStatus, listInstagramMedia, type InstagramMediaRow } from "@/server/instagram";
import { syncInstagramNow } from "../marketing-actions";

const n = (v: number | undefined) => (v === undefined ? "–" : v.toLocaleString("en-CA"));
const secs = (v: number | undefined) => (v === undefined ? "–" : `${(v / 1000).toFixed(1)} s`);

const POST_COLS: { key: string; label: string; fmt?: (v: number | undefined) => string }[] = [
  { key: "views", label: "Views" },
  { key: "reach", label: "Reach" },
  { key: "likes", label: "Likes" },
  { key: "comments", label: "Comments" },
  { key: "saved", label: "Saves" },
  { key: "shares", label: "Shares" },
];
const STORY_COLS: { key: string; label: string }[] = [
  { key: "views", label: "Views" },
  { key: "reach", label: "Reach" },
  { key: "replies", label: "Replies" },
  { key: "shares", label: "Shares" },
  { key: "profile_visits", label: "Profile visits" },
  { key: "follows", label: "Follows" },
];

/** The connected Instagram account's posts, Reels and stories with their stats. */
export default async function InstagramPage({ params, searchParams }: PageProps<"/b/[businessId]/instagram">) {
  const { businessId } = await params;
  const sp = await searchParams;
  const msg = typeof sp.msg === "string" ? sp.msg.slice(0, 300) : null;
  const { supabase, blueprint, userId } = await getBusinessContext(businessId);
  const base = `/b/${businessId}`;
  const ctx = { timezone: blueprint.business.timezone };
  const { data: me } = await supabase.from("memberships").select("role").eq("business_id", businessId).eq("user_id", userId ?? "").maybeSingle();
  const canManage = !!me && ["owner", "admin"].includes(me.role as string);

  const header = (
    <div className="mb-5 flex items-center gap-2.5">
      <MessageCircle className="h-5 w-5 text-accent" />
      <h1 className="flex-1 text-[22px] font-semibold tracking-[-0.02em]">Instagram</h1>
      <Link href={`${base}/post`} className="btn-primary cursor-pointer px-3 py-1.5 text-sm">New post</Link>
      <Link href={`${base}/settings/integrations/marketing#instagram-connect`} className="btn-ghost cursor-pointer px-3 py-1.5 text-sm">Settings</Link>
    </div>
  );
  const empty = (text: string) => (
    <div className="mx-auto max-w-4xl">
      {header}
      <div className="rounded-lg border border-dashed border-line p-10 text-center text-sm text-muted">{text}</div>
    </div>
  );
  if (!canManage) return empty("Only owners and admins can see Instagram stats here.");
  if (!instagramLoginConfigured()) return empty("Instagram isn’t switched on for this app yet.");
  const db = tenantDb(businessId);
  const status = await instagramStatus(db, businessId);
  if (!status) return empty("Connect your Instagram account in Settings › Integrations › Marketing to see its stats here.");
  const [stories, posts] = await Promise.all([listInstagramMedia(db, businessId, "story", 30), listInstagramMedia(db, businessId, "posts", 30)]);

  return (
    <div className="mx-auto max-w-4xl">
      {header}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <p className="flex-1 text-sm text-muted">
          {status.handle ?? status.name ?? "Your account"} · {status.statsAt ? `stats read ${formatDateTime(status.statsAt, ctx)}` : "stats come in within the hour"}
        </p>
        <form action={syncInstagramNow.bind(null, businessId)}>
          <button className="btn-ghost cursor-pointer px-3 py-1.5 text-sm">Refresh now</button>
        </form>
      </div>
      {msg && <p className={`mb-4 rounded-md px-3 py-2 text-[13px] ${msg.startsWith("error:") ? "bg-red-50 text-red-800" : "bg-accent-tint text-accent"}`}>{msg.startsWith("error:") ? msg.slice(6) : "Done. Posts, stories and stats are up to date."}</p>}
      {status.problem && !msg && <p className="mb-4 rounded-md bg-amber-50 px-3 py-2 text-[13px] text-amber-900">{status.problem}</p>}

      <h2 className="mb-1 text-sm font-semibold">Stories</h2>
      <p className="mb-2 text-xs text-muted">Instagram keeps a story’s stats for 24 hours. Tailor Waves keeps the last numbers after it ends.</p>
      <MediaTable rows={stories} cols={STORY_COLS} ctx={ctx} emptyText="No stories yet. Stories you post show up here within the hour." story />

      <h2 className="mb-2 mt-6 text-sm font-semibold">Posts and Reels</h2>
      <MediaTable rows={posts} cols={[...POST_COLS, { key: "ig_reels_avg_watch_time", label: "Avg watch", fmt: secs }]} ctx={ctx} emptyText="No posts yet." />
    </div>
  );
}

function MediaTable(props: { rows: InstagramMediaRow[]; cols: { key: string; label: string; fmt?: (v: number | undefined) => string }[]; ctx: { timezone: string }; emptyText: string; story?: boolean }) {
  if (!props.rows.length) return <div className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">{props.emptyText}</div>;
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            <th className="px-3 py-2 font-medium">{props.story ? "Story" : "Post"}</th>
            {props.cols.map((c) => <th key={c.key} className="px-3 py-2 text-right font-medium">{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {props.rows.map((r) => (
            <tr key={r.mediaId} className="border-b border-line-soft last:border-0">
              <td className="px-3 py-2">
                <div className="flex items-center gap-2.5">
                  {/* eslint-disable-next-line @next/next/no-img-element -- Instagram's own CDN address, shown as is */}
                  {r.thumbnail ? <img src={r.thumbnail} alt="" className="h-10 w-10 shrink-0 rounded object-cover" /> : <span className="h-10 w-10 shrink-0 rounded bg-line-soft" />}
                  <div className="min-w-0">
                    <p className="max-w-[260px] truncate">{r.caption || (r.kind === "story" ? "Story" : r.kind === "reel" ? "Reel" : "Post")}</p>
                    <p className="text-xs text-muted">
                      {r.postedAt ? formatDateTime(r.postedAt, props.ctx) : ""}
                      {r.kind === "reel" ? " · Reel" : ""}
                      {props.story ? (r.final ? " · ended" : " · live") : ""}
                      {r.permalink && (
                        <a href={r.permalink} target="_blank" rel="noreferrer" className="ml-1.5 inline-flex cursor-pointer items-center gap-0.5 hover:text-ink">
                          Open <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </p>
                  </div>
                </div>
              </td>
              {props.cols.map((c) => <td key={c.key} className="px-3 py-2 text-right font-mono tabular-nums">{(c.fmt ?? n)(r.metrics[c.key])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
