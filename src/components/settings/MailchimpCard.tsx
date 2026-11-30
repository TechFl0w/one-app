import { Mail } from "lucide-react";
import type { Audience, AudienceMode } from "@/integrations/mailchimp";

export interface MailchimpView {
  ok: boolean;
  account: string | null;
  error: string | null;
  listId: string | null;
  listName: string | null;
  mode: AudienceMode;
  syncedAt: string | null;
  syncCount: number | null;
  syncError: string | null;
}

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
  if (msg === "connected") return { tone: "ok", text: "Mailchimp is connected. Now choose the audience your clients go to." };
  if (msg === "cancelled") return { tone: "warn", text: "Mailchimp wasn’t connected — you can try again any time." };
  if (msg === "not_allowed") return { tone: "warn", text: "Only owners and admins can connect Mailchimp." };
  if (msg === "not_configured") return { tone: "warn", text: "Mailchimp isn’t switched on for this app yet." };
  if (msg.startsWith("synced:")) {
    const [, sent, skipped] = msg.split(":");
    return { tone: "ok", text: `Done — ${sent} ${sent === "1" ? "client is" : "clients are"} in your audience${Number(skipped) ? `. ${skipped} left out (no email, or didn’t agree to marketing).` : "."}` };
  }
  if (msg.startsWith("error:")) return { tone: "bad", text: msg.slice(6) };
  return { tone: "bad", text: "Mailchimp couldn’t be connected. Try again." };
}

/**
 * Mailchimp in Settings › Integrations: connect, pick the audience, choose who goes in (only
 * clients who agreed, by default), sync now, and how it's doing.
 */
export function MailchimpCard(props: {
  configured: boolean;
  canManage: boolean;
  connectHref: string;
  status: MailchimpView | null;
  audiences: Audience[];
  source: { label: string; consentLabel: string | null } | null;
  timezone: string;
  msg?: string;
  chooseAudience: (form: FormData) => Promise<void>;
  setMode: (form: FormData) => Promise<void>;
  syncNow: () => Promise<void>;
  disconnect: () => Promise<void>;
  addConsentField: () => Promise<void>;
}) {
  const { status: s, source } = props;
  const health = !props.configured ? "off" : !s ? "off" : !s.ok || s.syncError || !s.listId ? "attention" : "on";
  const badge = !props.configured ? "Coming soon" : !s ? "Not connected" : !s.ok ? "Needs connecting again" : !s.listId ? "Choose an audience" : s.syncError ? "Last sync failed" : "Connected";
  const note = message(props.msg);
  const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short", timeZone: props.timezone });
  const nobodyCanGo = !!s && s.mode === "consent" && !!source && !source.consentLabel;

  return (
    <div id="mailchimp" className="card scroll-mt-24 p-4">
      <div className="flex flex-wrap items-start gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-ground text-muted"><Mail className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold">Mailchimp — mailing list</p>
            <span className={`${BADGE} ${TONE[health]}`}>{DOT}{badge}</span>
          </div>
          <p className="mt-0.5 text-[13px] text-muted">
            {!props.configured
              ? "Keep your Mailchimp audience in step with your clients. It isn’t switched on for this app yet."
              : s
                ? `Connected to ${s.account ?? "your Mailchimp account"}${s.listName ? ` · clients go to “${s.listName}”` : ""}.`
                : "New and updated clients go into your Mailchimp audience by themselves."}
          </p>
          {s && (
            <p className={`mt-1 text-xs ${!s.ok || s.syncError ? "text-red-700" : "text-muted"}`}>
              {!s.ok ? s.error ?? "Mailchimp access was removed — connect again." : s.syncError ? `Last try failed: ${s.syncError}` : s.syncedAt ? `Last synced ${when(s.syncedAt)}${s.syncCount != null ? ` · ${s.syncCount} in the last full sync` : ""}` : "Nothing synced yet."}
            </p>
          )}
        </div>
        {props.configured && props.canManage && (!s || !s.ok) && <a className="btn-primary px-3 py-1.5 text-sm" href={props.connectHref}>{s ? "Connect again" : "Connect Mailchimp"}</a>}
        {s && props.canManage && <form action={props.disconnect}><button className="btn-ghost px-3 py-1.5 text-sm">Disconnect</button></form>}
      </div>

      {note && <p className={`mt-3 ${NOTE[note.tone]}`}>{note.text}</p>}
      {props.configured && !props.canManage && <p className="mt-3 text-xs text-muted">Only owners and admins can change this.</p>}

      {s?.ok && props.canManage && (
        <div className="mt-4 space-y-4 rounded-md border border-line-soft bg-ground p-4">
          {!source ? (
            <p className="text-[13px] text-muted">Your app has no clients list with email addresses yet, so there’s nothing to send. Ask the assistant to add one.</p>
          ) : (
            <>
              <form action={props.chooseAudience} className="flex flex-wrap items-end gap-2">
                <label className="min-w-0 flex-1">
                  <span className="label">Audience your {source.label.toLowerCase()} go to</span>
                  <select name="list" defaultValue={s.listId ?? ""} className="input" required>
                    <option value="" disabled>Choose an audience…</option>
                    {props.audiences.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.members.toLocaleString("en-CA")})</option>)}
                  </select>
                </label>
                <button className="btn-ghost px-3 py-2 text-sm">Save</button>
              </form>
              {props.audiences.length === 0 && <p className="text-xs text-muted">No audiences found. Make one in Mailchimp (Audience › All contacts), then reload this page.</p>}

              <form action={props.setMode} className="space-y-2">
                <p className="label">Who goes in</p>
                <label className="flex items-start gap-2 text-sm">
                  <input type="radio" name="mode" value="consent" defaultChecked={s.mode === "consent"} className="mt-1 accent-[var(--accent)]" />
                  <span>
                    <span className="font-medium">Only clients who agreed to marketing</span>
                    <span className="block text-xs text-muted">
                      {source.consentLabel ? `Clients with “${source.consentLabel}” ticked.` : `Your ${source.label.toLowerCase()} don’t have a tick box for this yet, so nobody will be added.`}
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2 text-sm">
                  <input type="radio" name="mode" value="everyone" defaultChecked={s.mode === "everyone"} className="mt-1 accent-[var(--accent)]" />
                  <span>
                    <span className="font-medium">Everyone with an email</span>
                    <span className="block text-xs text-amber-900">Only if every client agreed to get marketing emails from you — the law (CASL, GDPR, CAN-SPAM) requires it.{source.consentLabel ? ` Clients with “${source.consentLabel}” unticked are still left out.` : ""}</span>
                    <span className="mt-1 flex items-center gap-2 text-xs">
                      <input type="checkbox" name="confirm" defaultChecked={s.mode === "everyone"} className="accent-[var(--accent)]" /> I have permission to email all of them
                    </span>
                  </span>
                </label>
                <button className="btn-ghost px-3 py-1.5 text-sm">Save</button>
              </form>

              {nobodyCanGo && (
                <form action={props.addConsentField} className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-card p-3">
                  <p className="min-w-0 flex-1 text-[13px]">Add an “OK to email offers” tick box to your {source.label.toLowerCase()}, so you can mark who agreed.</p>
                  <button className="btn-primary px-3 py-1.5 text-sm">Add tick box</button>
                </form>
              )}

              {s.listId && (
                <form action={props.syncNow} className="flex flex-wrap items-center gap-2">
                  <button className="btn-ghost px-3 py-1.5 text-sm">Sync now</button>
                  <span className="text-xs text-muted">Sends every client who can go in. New and changed clients go by themselves. People who unsubscribed stay unsubscribed.</span>
                </form>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
