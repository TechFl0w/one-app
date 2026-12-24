import Link from "next/link";
import { Tractor } from "lucide-react";
import type { CnhStatus } from "@/server/cnhFieldOps";

const BADGE = "inline-flex items-center gap-1.5 rounded px-1.5 text-xs font-medium leading-[18px] whitespace-nowrap";
const DOT = <span aria-hidden className="h-1.5 w-1.5 rounded-[2px] bg-current" />;
const TONE = {
  on: "bg-[color-mix(in_srgb,var(--ok)_11%,var(--card))] text-[color-mix(in_srgb,var(--ok)_85%,var(--ink))]",
  attention: "bg-[color-mix(in_srgb,var(--warn)_13%,var(--card))] text-[color-mix(in_srgb,var(--warn)_85%,var(--ink))]",
  off: "bg-line-soft text-muted",
};
const NOTE = { ok: "rounded-md bg-accent-tint px-3 py-2 text-[13px] text-accent", bad: "rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800", warn: "rounded-md bg-amber-50 px-3 py-2 text-[13px] text-amber-900" };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function message(msg: string | undefined): { tone: keyof typeof NOTE; text: string } | null {
  if (!msg) return null;
  if (msg === "connected") return { tone: "ok", text: "FieldOps is connected. Press Bring in machines to add your machines and their hours." };
  if (msg.startsWith("synced:")) {
    const [, added, matched, hours] = msg.split(":").map(Number);
    if (!added && !matched) return { tone: "warn", text: "FieldOps has no machines on this account yet." };
    return { tone: "ok", text: `Done: ${plural(added, "new machine", "new machines")} added, ${plural(matched, "machine", "machines")} already here, ${plural(hours, "hours reading", "hours readings")} added.` };
  }
  if (msg === "cancelled") return { tone: "warn", text: "FieldOps wasn’t connected — you can try again any time." };
  if (msg === "not_allowed") return { tone: "warn", text: "Only owners and admins can connect FieldOps." };
  if (msg === "not_configured") return { tone: "warn", text: "CNH FieldOps isn’t switched on for this app yet." };
  if (msg === "no_offline_access") return { tone: "warn", text: "CNH didn’t give lasting access. Try again and allow access on CNH’s screen." };
  if (msg.startsWith("error:")) return { tone: "bad", text: msg.slice(6) };
  return { tone: "bad", text: "FieldOps couldn’t be connected. Check that you sign in with a FieldOps account that has the Farm Manager title, then try again." };
}

/** CNH FieldOps in Settings › Integrations: connect the farm's account, how it's doing, bring machines in. */
export function CnhCard(props: { configured: boolean; hasFarm: boolean; canManage: boolean; connectHref: string; equipmentHref: string; status: CnhStatus | null; timezone: string; msg?: string; syncNow: () => Promise<void>; disconnect: () => Promise<void> }) {
  const { status: s } = props;
  const health = !props.configured || !s ? "off" : !s.ok || s.syncError ? "attention" : "on";
  const badge = !props.configured ? "Coming soon" : !s ? "Not connected" : !s.ok ? "Needs connecting again" : s.syncError ? "Last sync failed" : "Connected";
  const note = message(props.msg);
  const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short", timeZone: props.timezone });
  const last = s?.lastSync;

  return (
    <div id="cnh" className="card scroll-mt-24 p-4">
      <div className="flex flex-wrap items-start gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-ground text-muted"><Tractor className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold">CNH FieldOps — Case IH, New Holland</p>
            <span className={`${BADGE} ${TONE[health]}`}>{DOT}{badge}</span>
            {s && s.environment === "stage" && <span className={`${BADGE} ${TONE.off}`}>CNH test setup</span>}
          </div>
          <p className="mt-0.5 text-[13px] text-muted">
            {!props.configured
              ? "Brings your machines and their hours in from FieldOps. It isn’t switched on for this app yet."
              : !props.hasFarm
                ? "This business has no farm equipment list to bring machines into."
                : s
                  ? `Connected${s.account ? ` as ${s.account}` : ""}. Machines are matched by serial number, so nothing is added twice.`
                  : "Sign in with your FieldOps account (Farm Manager) and allow Tailor Waves. Your machines and their hours then come into Equipment."}
          </p>
          {s && (
            <p className={`mt-1 text-xs ${!s.ok || s.syncError ? "text-red-700" : "text-muted"}`}>
              {!s.ok
                ? s.error ?? "FieldOps access was removed — connect again."
                : s.syncError
                  ? `Last try failed: ${s.syncError}`
                  : s.syncedAt
                    ? `Last brought in ${when(s.syncedAt)}${last ? ` · ${plural(last.machinesAdded ?? 0, "new machine", "new machines")}, ${plural(last.hoursAdded ?? 0, "hours reading", "hours readings")}` : ""}`
                    : "Nothing brought in yet."}
            </p>
          )}
        </div>
        {s?.ok && props.hasFarm && <Link href={props.equipmentHref} className="btn-ghost px-3 py-1.5 text-sm">Equipment</Link>}
        {props.configured && props.hasFarm && props.canManage && (!s || !s.ok) && <a className="btn-primary px-3 py-1.5 text-sm" href={props.connectHref}>{s ? "Connect again" : "Connect FieldOps"}</a>}
      </div>

      {note && <p className={`mt-3 ${NOTE[note.tone]}`}>{note.text}</p>}
      {props.configured && !props.canManage && <p className="mt-3 text-xs text-muted">Only owners and admins can change this.</p>}

      {s && props.canManage && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {s.ok && props.hasFarm && (
            <form action={props.syncNow}>
              <button className="btn-primary px-3 py-1.5 text-sm">Bring in machines</button>
            </form>
          )}
          <form action={props.disconnect}>
            <button className="btn-ghost px-3 py-1.5 text-sm">Disconnect</button>
          </form>
          <span className="text-xs text-muted">Disconnecting stops access at CNH. Machines and hours already brought in stay.</span>
        </div>
      )}
    </div>
  );
}
