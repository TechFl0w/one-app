import Link from "next/link";
import { MessageCircle } from "lucide-react";
import type { InstagramStatus } from "@/server/instagram";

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
  if (msg === "connected") return { tone: "ok", text: "Your Instagram account is connected." };
  if (msg === "connected_first") return { tone: "warn", text: "You shared more than one Instagram account, so the first one is connected. To connect another, disconnect and share only that one." };
  if (msg === "cancelled") return { tone: "warn", text: "Instagram wasn’t connected. You can try again any time." };
  if (msg === "not_allowed") return { tone: "warn", text: "Only owners and admins can connect Instagram." };
  if (msg === "not_configured") return { tone: "warn", text: "Instagram isn’t switched on for this app yet." };
  if (msg === "no_account") return { tone: "warn", text: "No Instagram account was shared. Connect again and tick your Instagram professional account on Facebook’s screen." };
  return { tone: "bad", text: "Instagram couldn’t be connected. Try again, and allow everything on Facebook’s screen." };
}

/** Instagram in Settings › Integrations › Marketing: connect the business's professional account. */
export function InstagramConnectCard(props: { configured: boolean; canManage: boolean; connectHref: string; statsHref: string; postHref?: string; status: InstagramStatus | null; msg?: string; disconnect: () => Promise<void> }) {
  const { status: s } = props;
  const health = !props.configured || !s ? "off" : !s.ok || s.problem ? "attention" : "on";
  const badge = !props.configured ? "Coming soon" : !s ? "Not connected" : !s.ok ? "Needs connecting again" : s.problem ? "Needs attention" : "Connected";
  const note = message(props.msg);

  return (
    <div id="instagram-connect" className="card scroll-mt-24 p-4">
      <div className="flex flex-wrap items-start gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-ground text-muted"><MessageCircle className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold">Instagram account</p>
            <span className={`${BADGE} ${TONE[health]}`}>{DOT}{badge}</span>
          </div>
          <p className="mt-0.5 text-[13px] text-muted">
            {!props.configured
              ? "Connect your Instagram professional account so its messages and comments come into Tailor Waves. It isn’t switched on for this app yet."
              : s
                ? `Connected to ${s.handle ?? s.name ?? "your account"}.`
                : "Connect your Instagram professional account to see your posts’ and stories’ stats, and bring its messages and comments into Tailor Waves. You sign in on Facebook’s screen."}
          </p>
          {s?.problem && <p className="mt-1 text-xs text-red-700">{s.problem}</p>}
        </div>
        {s?.ok && props.canManage && props.postHref && <Link href={props.postHref} className="btn-ghost cursor-pointer px-3 py-1.5 text-sm">New post</Link>}
        {s?.ok && props.canManage && <Link href={props.statsHref} className="btn-ghost cursor-pointer px-3 py-1.5 text-sm">Stats</Link>}
        {props.configured && props.canManage && (!s || !s.ok || !!s.problem) && (
          <a className="btn-primary cursor-pointer px-3 py-1.5 text-sm" href={props.connectHref}>{s ? "Connect again" : "Connect Instagram"}</a>
        )}
      </div>

      {note && <p className={`mt-3 ${NOTE[note.tone]}`}>{note.text}</p>}
      {props.configured && !props.canManage && <p className="mt-3 text-xs text-muted">Only owners and admins can change this.</p>}

      {s && props.canManage && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <form action={props.disconnect}>
            <button className="btn-ghost cursor-pointer px-3 py-1.5 text-sm">Disconnect</button>
          </form>
          <span className="text-xs text-muted">Disconnecting removes the account from Tailor Waves; nothing changes on Instagram.</span>
        </div>
      )}
    </div>
  );
}
