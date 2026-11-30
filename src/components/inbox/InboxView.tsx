"use client";

import { useState, useTransition } from "react";
import { Mail, Search } from "lucide-react";

export interface InboxItem {
  id: number;
  from_address: string;
  from_name: string | null;
  subject: string | null;
  text_body: string | null;
  received_at: string;
  read_at: string | null;
  forwarded_at: string | null;
}

/** The business's Inbox: emails sent to its inbound address. Opening one marks it read. */
export function InboxView({
  items: initial,
  inboundAddress,
  timezone,
  markRead,
  tabs,
}: {
  tabs?: React.ReactNode;
  items: InboxItem[];
  inboundAddress: string;
  timezone: string;
  markRead?: (id: number) => Promise<void>;
}) {
  const [items, setItems] = useState(initial);
  const [openId, setOpenId] = useState<number | null>(null);
  const [, startTransition] = useTransition();
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const shown = needle ? items.filter((i) => [i.from_name, i.from_address, i.subject].some((v) => v?.toLowerCase().includes(needle))) : items;
  const open = items.find((i) => i.id === openId);
  const when = (iso: string) =>
    new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: timezone }).format(new Date(iso));

  const select = (id: number) => {
    setOpenId(id);
    const item = items.find((i) => i.id === id);
    if (item && !item.read_at) {
      setItems((list) => list.map((i) => (i.id === id ? { ...i, read_at: new Date().toISOString() } : i)));
      if (markRead) startTransition(() => markRead(id));
    }
  };

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="mb-4 text-[22px] font-semibold tracking-[-0.02em]">Inbox</h1>
      {tabs}
      <p className="mb-4 text-[13px] text-muted">
        Emails to <span className="font-medium text-ink">{inboundAddress}</span> land here. Forward order or booking emails to it, or use it as your reply address.
      </p>
      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line p-10 text-center text-sm text-muted">
          <Mail className="h-5 w-5 text-faint" />
          No messages yet.
        </div>
      ) : (
        <div className="card grid min-h-[60vh] overflow-hidden md:grid-cols-[320px_1fr]">
          <div className="flex min-w-0 flex-col border-b border-line md:border-b-0 md:border-r">
          <div className="border-b border-line p-2">
            <label className="flex h-8 items-center gap-2 rounded-md border border-line bg-ground px-2.5 text-faint focus-within:border-accent">
              <Search className="h-3.5 w-3.5 shrink-0" />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search messages" aria-label="Search messages" className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-faint" />
            </label>
          </div>
          <ul className="divide-y divide-line-soft" aria-label="Messages">
            {shown.length === 0 && <li className="px-4 py-6 text-center text-[13px] text-muted">No messages match.</li>}
            {shown.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={() => select(m.id)}
                  aria-current={m.id === openId}
                  className={`block w-full px-4 py-2.5 text-left ${m.id === openId ? "bg-accent-tint" : "hover:bg-ink/[0.025]"}`}
                >
                  <div className="flex items-baseline gap-2">
                    {!m.read_at && <span className="h-1.5 w-1.5 shrink-0 -translate-y-px rounded-full bg-accent" aria-label="Unread" />}
                    <span className={`min-w-0 flex-1 truncate text-sm ${m.read_at ? "" : "font-semibold"}`}>{m.from_name ?? m.from_address}</span>
                    <span className="num shrink-0 text-[11px] text-faint">{when(m.received_at)}</span>
                  </div>
                  <p className="truncate text-[13px] text-muted">{m.subject ?? "(no subject)"}</p>
                </button>
              </li>
            ))}
          </ul>
          </div>
          {!open && <p className="hidden items-center justify-center p-6 text-sm text-muted md:flex">Pick a message to read it.</p>}
          {open && (
            <article className="min-w-0 p-5">
              <h2 className="text-[15px] font-semibold">{open.subject ?? "(no subject)"}</h2>
              <p className="mt-1 text-[13px] text-muted">
                {open.from_name ? `${open.from_name} · ` : ""}
                <a className="hover:underline" href={`mailto:${open.from_address}`}>{open.from_address}</a> · <span className="num text-xs">{when(open.received_at)}</span>
                {open.forwarded_at && " · forwarded to you"}
              </p>
              <div className="mt-4 whitespace-pre-wrap border-t border-line-soft pt-4 text-sm leading-relaxed">{open.text_body ?? "This message has no plain-text part."}</div>
              <a className="btn-primary mt-5" href={`mailto:${open.from_address}?subject=${encodeURIComponent(`Re: ${open.subject ?? ""}`)}`}>Reply</a>
            </article>
          )}
        </div>
      )}
    </div>
  );
}
