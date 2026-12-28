import Link from "next/link";
import { listShops } from "@/server/ownerInvites";
import { INVITE_STATE_LABEL } from "@/engine/ownerInvite";
import { InviteOwner, InviteActions } from "./InviteOwner";
import { OwnNumbers } from "./OwnNumbers";
import { listOwnNumbers } from "@/server/staffTexts";

const when = (iso?: string | null) => (iso ? new Intl.DateTimeFormat("en-CA", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso)) : "—");

const TONE: Record<string, string> = {
  accepted: "bg-accent/10 text-accent",
  sent: "bg-ink/[0.05] text-ink",
  not_sent: "bg-warn/10 text-warn",
  expired: "bg-ink/[0.05] text-muted",
  revoked: "bg-ink/[0.05] text-muted",
};

/**
 * Shops you set up for their owners: open any of them (you stay signed in as yourself), and invite
 * the owner by email. They open the link, sign in as themselves and the shop becomes theirs.
 */
export default async function ControlShops() {
  const [shops, numbers] = await Promise.all([listShops(), listOwnNumbers()]);
  return (
    <main className="mx-auto w-full max-w-[1100px] flex-1 space-y-5 px-4 py-6 md:px-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Shops</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Shops you built for their owners. Open one to work on it as yourself, then invite the owner: they get a link, sign in with their own email (no password) and the shop is theirs. Their free month starts when they open it.
          </p>
        </div>
        <Link href="/?new=1" className="btn-primary px-3 py-1.5 text-sm">+ New shop</Link>
      </div>

      <OwnNumbers rows={numbers} />

      <InviteOwner shops={shops.filter((s) => s.invite?.state !== "accepted").map((s) => ({ id: s.id, name: s.name }))} />

      <section className="card overflow-x-auto">
        <table className="w-full min-w-max text-sm">
          <thead>
            <tr className="border-b border-line text-left">
              {["Shop", "Owner", "Invite", "Sent", "Free days", ""].map((h, i) => (
                <th key={i} scope="col" className="h-8 whitespace-nowrap px-4 text-[11px] font-medium tracking-wide text-faint">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shops.map((s) => {
              const inv = s.invite;
              return (
                <tr key={s.id} className="border-b border-line-soft last:border-0 hover:bg-ink/[0.025]">
                  <td className="h-11 px-4 font-medium">
                    <Link href={`/b/${s.id}`} className="text-accent hover:underline">{s.name}</Link>
                  </td>
                  <td className="h-11 px-4">{inv ? <>{inv.owner_name ? `${inv.owner_name} · ` : ""}<span className="text-muted">{inv.email}</span></> : <span className="text-muted">Not invited yet</span>}</td>
                  <td className="h-11 px-4">
                    {inv && (
                      <span className={`rounded-md px-2 py-0.5 text-[12px] font-medium ${TONE[inv.state]}`} title={inv.send_error ?? undefined}>
                        {INVITE_STATE_LABEL[inv.state]}
                      </span>
                    )}
                  </td>
                  <td className="num h-11 px-4 text-[13px] text-muted">{when(inv?.accepted_at ?? inv?.sent_at)}</td>
                  <td className="num h-11 px-4">{inv ? inv.free_days : "—"}</td>
                  <td className="h-11 px-4 text-right">{inv && (inv.state === "sent" || inv.state === "not_sent" || inv.state === "expired") && <InviteActions inviteId={inv.id} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!shops.length && (
          <p className="m-4 rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">
            No shops yet. <Link href="/?new=1" className="text-accent hover:underline">Build one</Link> for a shop, then invite its owner here.
          </p>
        )}
      </section>
    </main>
  );
}
