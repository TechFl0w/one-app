"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Image as ImageIcon, Search, Video } from "lucide-react";
import type { SocialPost } from "@/server/social";
import type { SocialProvider } from "@/integrations/social/types";
import { BADGE, DOT, NetworkMark, TONE } from "./networks";

const STATUS: Record<SocialPost["status"], [string, keyof typeof TONE]> = {
  scheduled: ["Scheduled", "off"],
  publishing: ["Posting", "warn"],
  done: ["Posted", "ok"],
  partly: ["Partly posted", "warn"],
  failed: ["Failed", "bad"],
  cancelled: ["Cancelled", "off"],
};

/** Every post, newest first, with search and a status filter; per account: posted, processing or why it failed. */
export function PostList(props: {
  posts: SocialPost[];
  accounts: { id: string; provider: SocialProvider; name: string; pictureUrl: string | null }[];
  timezone: string;
  canManage: boolean;
  retry: (id: string) => Promise<{ ok: boolean; error?: string }>;
  cancel: (id: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"all" | SocialPost["status"]>("all");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const shown = props.posts.filter((p) => (status === "all" || p.status === status) && (!q || p.text.toLowerCase().includes(q.toLowerCase())));
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>) => start(async () => {
    const r = await fn();
    setError(r.ok ? null : r.error ?? "Couldn’t do that");
    router.refresh();
  });
  const fmt = (iso: string) => new Date(iso).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short", timeZone: props.timezone });

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
          <input className="input pl-8" placeholder="Search posts" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Status">
          <option value="all">All posts</option>
          {Object.entries(STATUS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </div>
      {error && <p className="mb-3 rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800">{error}</p>}
      {shown.length === 0 ? (
        <div className="card p-8 text-center text-sm text-muted">{props.posts.length ? "No posts match." : "No posts yet. Write your first with “New post”."}</div>
      ) : (
        <ul className="space-y-2">
          {shown.map((p) => {
            const photos = p.media.filter((m) => !m.mime.startsWith("video/")).length;
            const videos = p.media.length - photos;
            const failed = Object.values(p.results).some((r) => r.status === "failed");
            return (
              <li key={p.id} className="card p-4">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <span className={`${BADGE} ${TONE[STATUS[p.status][1]]}`}>{DOT}{STATUS[p.status][0]}</span>
                      <span className="num text-xs text-muted">{p.status === "scheduled" && p.scheduledAt ? `for ${fmt(p.scheduledAt)}` : fmt(p.createdAt)}</span>
                      {photos > 0 && <span className="flex items-center gap-1 text-xs text-muted"><ImageIcon className="h-3.5 w-3.5" />{photos}</span>}
                      {videos > 0 && <span className="flex items-center gap-1 text-xs text-muted"><Video className="h-3.5 w-3.5" />{videos}</span>}
                    </div>
                    <p className="line-clamp-3 whitespace-pre-line text-sm">{p.text || <span className="text-muted">(no text)</span>}</p>
                    {p.link && <p className="mt-1 truncate text-xs text-muted">{p.link}</p>}
                  </div>
                  {props.canManage && (
                    <div className="flex gap-2">
                      {p.status === "scheduled" && <button disabled={pending} className="btn-ghost px-2.5 py-1 text-xs" onClick={() => act(() => props.cancel(p.id))}>Cancel</button>}
                      {failed && p.status !== "publishing" && <button disabled={pending} className="btn-ghost px-2.5 py-1 text-xs" onClick={() => act(() => props.retry(p.id))}>Try again</button>}
                    </div>
                  )}
                </div>
                <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2 border-t border-line-soft pt-3">
                  {p.accountIds.map((id) => {
                    const a = props.accounts.find((x) => x.id === id);
                    const r = p.results[id];
                    const label = !r ? (p.status === "scheduled" ? "Waiting" : p.status === "cancelled" ? "Not sent" : "Sending") : r.status === "done" ? "Posted" : r.status === "processing" ? "Processing" : "Failed";
                    return (
                      <li key={id} className="flex max-w-full items-start gap-1.5 text-xs" title={r?.error ?? r?.note ?? undefined}>
                        {a ? <NetworkMark provider={a.provider} picture={a.pictureUrl} size={18} /> : null}
                        <span className="min-w-0">
                          <span className="font-medium">{a?.name ?? "Disconnected account"}</span>{" "}
                          {r?.url ? <a className="text-accent hover:underline" href={r.url} target="_blank" rel="noreferrer">{label} ↗</a> : <span className={r?.status === "failed" ? "text-red-700" : "text-muted"}>{label}</span>}
                          {r?.status === "failed" && r.error && <span className="block text-red-700">{r.error}</span>}
                          {r?.note && <span className="block text-muted">{r.note}</span>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
