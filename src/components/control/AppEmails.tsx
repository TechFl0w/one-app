import Link from "next/link";
import type { AppEmail } from "@/engine/appEmails";

const ROLE: Record<string, string> = { owner: "Owner", admin: "Admin", staff: "Staff" };

/** The small tag after an email: the person's role, "Invited", or the connected service. */
function Tag({ e }: { e: AppEmail }) {
  const text = e.kind === "account" ? e.label : e.kind === "invite" ? `Invited · ${ROLE[e.label] ?? e.label}` : (ROLE[e.label] ?? e.label);
  const tone = e.stale ? "bg-warn/10 text-warn" : e.kind === "member" && e.label === "owner" ? "bg-accent-tint text-accent" : "bg-ink/[0.05] text-muted";
  const note = e.stale ? (e.kind === "invite" ? " · expired" : " · not working") : "";
  return <span className={`whitespace-nowrap rounded px-1.5 text-[11px] font-medium leading-[18px] ${tone}`}>{text}{note}</span>;
}

/** Apps table cell: the first few emails with their tags, then how many more. */
export function AppEmailsCell({ emails, href, max = 3 }: { emails: AppEmail[]; href: string; max?: number }) {
  if (!emails.length) return <span className="text-[13px] text-muted">None</span>;
  const shown = emails.slice(0, max);
  return (
    <ul className="space-y-1 py-2">
      {shown.map((e, i) => (
        <li key={`${e.kind}-${e.label}-${e.email}-${i}`} className="flex items-center gap-2 text-[13px]">
          <span className="truncate">{e.email}</span>
          <Tag e={e} />
        </li>
      ))}
      {emails.length > max && (
        <li>
          <Link href={href} className="text-[12px] text-accent hover:underline">+{emails.length - max} more</Link>
        </li>
      )}
    </ul>
  );
}

const GROUPS: { kind: AppEmail["kind"]; title: string; empty: string }[] = [
  { kind: "member", title: "Signs in", empty: "Nobody signs in to this app." },
  { kind: "invite", title: "Invited, not joined yet", empty: "No open invites." },
  { kind: "account", title: "Connected accounts", empty: "No outside accounts connected." },
];

/** App page card: every connected email, grouped. */
export function AppEmailsCard({ emails }: { emails: AppEmail[] }) {
  return (
    <section className="card p-5">
      <h2 className="mb-1 text-[15px] font-semibold">Connected emails</h2>
      <p className="mb-4 text-[13px] text-muted">Who signs in to this app, who has been invited, and the outside accounts the shop connected.</p>
      <div className="grid gap-5 md:grid-cols-3">
        {GROUPS.map((g) => {
          const list = emails.filter((e) => e.kind === g.kind);
          return (
            <div key={g.kind}>
              <h3 className="mb-2 text-sm font-semibold">{g.title} <span className="num ml-1 font-normal text-muted">{list.length}</span></h3>
              {!list.length && <p className="text-[13px] text-muted">{g.empty}</p>}
              <ul className="space-y-2">
                {list.map((e, i) => (
                  <li key={`${e.label}-${e.email}-${i}`} className="text-sm">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="break-all">{e.email}</span>
                      <Tag e={e} />
                    </span>
                    {e.name && <span className="block text-[12px] text-muted">{e.name}</span>}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
