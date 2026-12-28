import Link from "next/link";
import { ExternalLink, Flag } from "lucide-react";
import { getBusinessContext } from "@/server/context";
import { tenantDb } from "@/lib/supabase/tenant";
import { formatDateTime } from "@/components/blocks/format";
import { pageLoginConfigured } from "@/integrations/metaPages";
import { facebookPageStatus, listFacebookPosts } from "@/server/facebookPage";
import { syncFacebookPageNow } from "../marketing-actions";

const n = (v: number | undefined) => (v === undefined ? "–" : v.toLocaleString("en-CA"));

const COLS: { key: string; label: string }[] = [
  { key: "views", label: "Views" },
  { key: "viewers", label: "Viewers" },
  { key: "reactions", label: "Reactions" },
  { key: "comments", label: "Comments" },
  { key: "shares", label: "Shares" },
  { key: "clicks", label: "Clicks" },
];

/** The connected Facebook Page's latest posts with their stats. */
export default async function FacebookPage({ params, searchParams }: PageProps<"/b/[businessId]/facebook">) {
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
      <Flag className="h-5 w-5 text-accent" />
      <h1 className="flex-1 text-[22px] font-semibold tracking-[-0.02em]">Facebook Page</h1>
      <Link href={`${base}/post`} className="btn-primary cursor-pointer px-3 py-1.5 text-sm">New post</Link>
      <Link href={`${base}/settings/integrations/marketing#facebook-connect`} className="btn-ghost cursor-pointer px-3 py-1.5 text-sm">Settings</Link>
    </div>
  );
  const empty = (text: string) => (
    <div className="mx-auto max-w-4xl">
      {header}
      <div className="rounded-lg border border-dashed border-line p-10 text-center text-sm text-muted">{text}</div>
    </div>
  );
  if (!canManage) return empty("Only owners and admins can see Facebook stats here.");
  if (!pageLoginConfigured()) return empty("Facebook Pages aren’t switched on for this app yet.");
  const db = tenantDb(businessId);
  const status = await facebookPageStatus(db, businessId);
  if (!status) return empty("Connect your Facebook Page in Settings › Integrations › Marketing to see its stats here.");
  const posts = await listFacebookPosts(db, businessId, 30);

  return (
    <div className="mx-auto max-w-4xl">
      {header}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <p className="flex-1 text-sm text-muted">
          {status.name ?? "Your Page"} · {status.statsAt ? `stats read ${formatDateTime(status.statsAt, ctx)}` : "stats come in within the hour"}
        </p>
        <form action={syncFacebookPageNow.bind(null, businessId)}>
          <button className="btn-ghost cursor-pointer px-3 py-1.5 text-sm">Refresh now</button>
        </form>
      </div>
      {msg && <p className={`mb-4 rounded-md px-3 py-2 text-[13px] ${msg.startsWith("error:") ? "bg-red-50 text-red-800" : "bg-accent-tint text-accent"}`}>{msg.startsWith("error:") ? msg.slice(6) : "Done. Posts and stats are up to date."}</p>}
      {status.problem && !msg && <p className="mb-4 rounded-md bg-amber-50 px-3 py-2 text-[13px] text-amber-900">{status.problem}</p>}

      <h2 className="mb-2 text-sm font-semibold">Posts</h2>
      {!posts.length ? (
        <div className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">No posts yet. Posts on your Page show up here within the hour.</div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="px-3 py-2 font-medium">Post</th>
                {COLS.map((c) => <th key={c.key} className="px-3 py-2 text-right font-medium">{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {posts.map((r) => (
                <tr key={r.postId} className="border-b border-line-soft last:border-0">
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2.5">
                      {/* eslint-disable-next-line @next/next/no-img-element -- Facebook's own CDN address, shown as is */}
                      {r.picture ? <img src={r.picture} alt="" className="h-10 w-10 shrink-0 rounded object-cover" /> : <span className="h-10 w-10 shrink-0 rounded bg-line-soft" />}
                      <div className="min-w-0">
                        <p className="max-w-[260px] truncate">{r.message || "Post"}</p>
                        <p className="text-xs text-muted">
                          {r.postedAt ? formatDateTime(r.postedAt, ctx) : ""}
                          {r.permalink && (
                            <a href={r.permalink} target="_blank" rel="noreferrer" className="ml-1.5 inline-flex cursor-pointer items-center gap-0.5 hover:text-ink">
                              Open <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </p>
                      </div>
                    </div>
                  </td>
                  {COLS.map((c) => <td key={c.key} className="px-3 py-2 text-right font-mono tabular-nums">{n(r.metrics[c.key])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
