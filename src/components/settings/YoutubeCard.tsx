import Link from "next/link";
import { Video } from "lucide-react";
import type { YoutubeStatus } from "@/server/youtube";

const BADGE = "inline-flex items-center gap-1.5 rounded px-1.5 text-xs font-medium leading-[18px] whitespace-nowrap";
const DOT = <span aria-hidden className="h-1.5 w-1.5 rounded-[2px] bg-current" />;
const TONE = {
  on: "bg-[color-mix(in_srgb,var(--ok)_11%,var(--card))] text-[color-mix(in_srgb,var(--ok)_85%,var(--ink))]",
  attention: "bg-[color-mix(in_srgb,var(--warn)_13%,var(--card))] text-[color-mix(in_srgb,var(--warn)_85%,var(--ink))]",
  off: "bg-line-soft text-muted",
};
const NOTE = { ok: "rounded-md bg-accent-tint px-3 py-2 text-[13px] text-accent", bad: "rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800", warn: "rounded-md bg-amber-50 px-3 py-2 text-[13px] text-amber-900" };

function message(msg: string | undefined): { tone: keyof typeof NOTE; text: string } | null {
  if (!msg) return null;
  if (msg === "connected") return { tone: "ok", text: "Your channel is connected. Comments and stats come in within a few minutes." };
  if (msg === "synced") return { tone: "ok", text: "Done. Comments and stats are up to date." };
  if (msg === "cancelled") return { tone: "warn", text: "YouTube wasn’t connected — you can try again any time." };
  if (msg === "not_allowed") return { tone: "warn", text: "Only owners and admins can connect YouTube." };
  if (msg === "not_configured") return { tone: "warn", text: "YouTube isn’t switched on for this app yet." };
  if (msg === "no_channel") return { tone: "warn", text: "That Google account has no YouTube channel. Sign in with the account that owns your channel." };
  if (msg === "no_offline_access") return { tone: "warn", text: "Google didn’t give lasting access. Try again and allow every box on Google’s screen." };
  if (msg.startsWith("error:")) return { tone: "bad", text: msg.slice(6) };
  return { tone: "bad", text: "YouTube couldn’t be connected. Try again, and tick every box on Google’s screen." };
}

/** YouTube in Settings › Integrations: connect the channel, how it's doing, sync now, and a way into the inbox. */
export function YoutubeCard(props: { configured: boolean; canManage: boolean; connectHref: string; inboxHref: string; status: YoutubeStatus | null; timezone: string; msg?: string; syncNow: () => Promise<void>; disconnect: () => Promise<void> }) {
  const { status: s } = props;
  const health = !props.configured || !s ? "off" : !s.ok || s.syncError ? "attention" : "on";
  const badge = !props.configured ? "Coming soon" : !s ? "Not connected" : !s.ok ? "Needs connecting again" : s.syncError ? "Last sync failed" : "Connected";
  const note = message(props.msg);
  const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short", timeZone: props.timezone });

  return (
    <div id="youtube" className="card scroll-mt-24 p-4">
      <div className="flex flex-wrap items-start gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-ground text-muted"><Video className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold">YouTube — your channel</p>
            <span className={`${BADGE} ${TONE[health]}`}>{DOT}{badge}</span>
          </div>
          <p className="mt-0.5 text-[13px] text-muted">
            {!props.configured
              ? "Post videos, answer comments and see your stats here. It isn’t switched on for this app yet."
              : s
                ? `Connected to ${s.channel ?? "your channel"}${s.handle ? ` (${s.handle})` : ""}${s.subscribers !== null ? ` · ${s.subscribers.toLocaleString("en-CA")} subscribers` : ""}.`
                : "Post videos, answer comments and see your stats without leaving the app. The assistant can do it for you, after you confirm."}
          </p>
          {s && (
            <p className={`mt-1 text-xs ${!s.ok || s.syncError ? "text-red-700" : "text-muted"}`}>
              {!s.ok ? s.error ?? "YouTube access was removed — connect again." : s.syncError ? `Last try failed: ${s.syncError}` : s.commentsSyncedAt ? `Comments checked ${when(s.commentsSyncedAt)}` : "Comments and stats come in within a few minutes."}
            </p>
          )}
          {s?.ok && (s.newComments > 0 || s.waitingUploads > 0) && (
            <p className="mt-1 text-xs text-muted">
              {[s.newComments > 0 ? `${s.newComments} new ${s.newComments === 1 ? "comment" : "comments"}` : null, s.waitingUploads > 0 ? `${s.waitingUploads} ${s.waitingUploads === 1 ? "video" : "videos"} uploading` : null].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
        {s && props.canManage && <Link href={props.inboxHref} className="btn-ghost px-3 py-1.5 text-sm">Open</Link>}
        {props.configured && props.canManage && (!s || !s.ok) && <a className="btn-primary px-3 py-1.5 text-sm" href={props.connectHref}>{s ? "Connect again" : "Connect YouTube"}</a>}
      </div>

      {note && <p className={`mt-3 ${NOTE[note.tone]}`}>{note.text}</p>}
      {props.configured && !props.canManage && <p className="mt-3 text-xs text-muted">Only owners and admins can change this.</p>}

      {s && props.canManage && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {s.ok && (
            <form action={props.syncNow}>
              <button className="btn-ghost px-3 py-1.5 text-sm">Sync now</button>
            </form>
          )}
          <form action={props.disconnect}>
            <button className="btn-ghost px-3 py-1.5 text-sm">Disconnect</button>
          </form>
          <span className="text-xs text-muted">Disconnecting removes the copied comments and stats here; nothing changes on YouTube.</span>
        </div>
      )}
    </div>
  );
}
