"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, FileText, Mail, MailOpen, MapPin, Phone, Plus, Search, UserPlus, UserRound } from "lucide-react";
import { Pill } from "@/components/blocks/format";
import { useRecordOpener } from "@/components/blocks/RecordOpener";
import { useSandbox } from "@/components/sandbox/SandboxProvider";
import { ENQUIRY_STATUSES, ENQUIRY_TABLE, EQ, replySubject, type EnquiryStatus } from "@/engine/enquiries";

export interface EnquiryItem {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  message?: string;
  service?: string;
  address?: string;
  details?: string;
  from?: string;
  status: EnquiryStatus;
  clientId?: string;
  clientName?: string;
  /** When it came in (ISO), how long ago, and the exact time in the business's time zone. */
  received: string;
  ago: string;
  exact: string;
}

/** What the one-click actions can do in this business (worked out on the server from its setup). */
export interface EnquiryTools {
  business: string;
  /** The clients table and where a client's name, email and phone go. */
  clients?: { table: string; name?: string; email?: string; phone?: string };
  /** A quote that opens in the quote editor; `customer` is its link to the client. */
  quote?: { table: string; label: string; customer?: string };
  /** An outside booking link, or the bookings table with its link to the client. */
  booking?: { url?: string; table?: string; client?: string };
}

type Tab = EnquiryStatus | "all";
const STATUS = new Map(ENQUIRY_STATUSES.map((s) => [s.id, s] as const));

export function EnquiriesView({ items, tools, ready, fresh }: { items: EnquiryItem[]; tools: EnquiryTools; ready: boolean; /** The inbox was just made: reload once so the menu and forms know it. */ fresh?: boolean }) {
  const router = useRouter();
  const opener = useRecordOpener();
  useEffect(() => {
    if (fresh) router.refresh();
  }, [fresh, router]);
  // New ones first; with none waiting, everything.
  const [tab, setTab] = useState<Tab>(() => (items.some((e) => e.status === "opt_eq_new") ? "opt_eq_new" : "all"));
  const [q, setQ] = useState("");
  // Status changes show straight away; the page reloads with the saved values behind them.
  const [local, setLocal] = useState<Record<string, EnquiryStatus>>({});
  const list = useMemo(() => items.map((e) => (local[e.id] ? { ...e, status: local[e.id] } : e)), [items, local]);
  const counts = useMemo(() => {
    const c = new Map<Tab, number>([["all", list.length]]);
    for (const e of list) c.set(e.status, (c.get(e.status) ?? 0) + 1);
    return c;
  }, [list]);
  const needle = q.trim().toLowerCase();
  const shown = list.filter(
    (e) => (tab === "all" || e.status === tab) && (!needle || [e.name, e.email, e.phone, e.message, e.service, e.details, e.address].some((v) => v?.toLowerCase().includes(needle))),
  );
  const tabs: { id: Tab; label: string }[] = [...ENQUIRY_STATUSES.map((s) => ({ id: s.id as Tab, label: s.label })), { id: "all", label: "All" }];

  return (
    <div>
      <div className="mb-4 flex items-center gap-2.5">
        <MailOpen className="h-5 w-5 text-accent" />
        <h1 className="flex-1 text-[22px] font-semibold tracking-[-0.02em]">Enquiries</h1>
        {ready && opener && (
          <button type="button" className="btn-primary" onClick={() => opener.form({ table: ENQUIRY_TABLE, defaults: { [EQ.received]: new Date().toISOString() } })}>
            <Plus className="h-4 w-4" /> New enquiry
          </button>
        )}
      </div>
      <nav className="mb-3 flex gap-4 overflow-x-auto border-b border-line" aria-label="Enquiries by status">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            aria-pressed={tab === t.id}
            className={`-mb-px shrink-0 border-b-2 py-2.5 text-sm font-medium transition-colors ${tab === t.id ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"}`}
          >
            {t.label}
            <span className="num ml-1.5 text-xs text-faint">{counts.get(t.id) ?? 0}</span>
          </button>
        ))}
      </nav>
      <div className="relative mb-4" role="search">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, email, phone, message or service" aria-label="Search enquiries" className="w-full rounded-md border border-line bg-card py-1.5 pl-8 pr-3 text-sm placeholder:text-faint" />
      </div>
      {shown.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line p-10 text-center text-sm text-muted">
          {!ready
            ? "Only owners and admins can turn on the Enquiries inbox. Ask one of them to open this page once."
            : items.length === 0
              ? "Enquiries from your website forms show up here."
              : needle
                ? "No enquiries match your search."
                : "Nothing here right now."}
        </div>
      ) : (
        <ul className="space-y-3">
          {shown.map((e) => (
            <EnquiryCard key={e.id} e={e} tools={tools} setStatus={(id, s) => setLocal((m) => ({ ...m, [id]: s }))} />
          ))}
        </ul>
      )}
    </div>
  );
}

function EnquiryCard({ e, tools, setStatus }: { e: EnquiryItem; tools: EnquiryTools; setStatus: (id: string, s: EnquiryStatus) => void }) {
  const sandbox = useSandbox();
  const opener = useRecordOpener();
  const router = useRouter();
  const [busy, startBusy] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const status = STATUS.get(e.status);

  const save = async (data: Record<string, unknown>) => {
    if (!sandbox) return false;
    setError(null);
    const r = await sandbox.bridge.update(ENQUIRY_TABLE, e.id, data);
    if (!r.ok) setError(r.error);
    return r.ok;
  };
  const mark = (s: EnquiryStatus) => {
    const before = e.status;
    setStatus(e.id, s);
    startBusy(async () => {
      if (await save({ [EQ.status]: s })) router.refresh();
      else setStatus(e.id, before);
    });
  };

  // Making them a client: their name, email and phone into the clients table, then the link.
  const linkClient = () =>
    startBusy(async () => {
      const c = tools.clients;
      if (!sandbox || !c?.name) return;
      setError(null);
      const data: Record<string, unknown> = { [c.name]: e.name };
      if (c.email && e.email) data[c.email] = e.email;
      if (c.phone && e.phone) data[c.phone] = e.phone;
      const made = await sandbox.bridge.create(c.table, data);
      if (!made.ok) return setError(made.error);
      if (await save({ [EQ.client]: made.value.id })) router.refresh();
    });

  const prefill = (field: string | undefined) => (field && e.clientId ? { defaults: { [field]: e.clientId } } : {});
  const mailto = e.email ? `mailto:${e.email}?subject=${encodeURIComponent(replySubject(e.service, tools.business))}` : null;
  const action = "inline-flex items-center gap-1.5 rounded-md border border-line bg-card px-2.5 py-1 text-sm font-medium hover:bg-ink/[0.04] disabled:opacity-50";

  return (
    <li className="card p-4">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-[15px] font-semibold">{e.name}</h2>
            {status && <Pill label={status.label} color={status.color} />}
          </div>
          <p className="mt-0.5 text-xs text-faint">
            <time dateTime={e.received} title={e.exact}>{e.ago}</time>
            <span className="num"> · {e.exact}</span>
            {e.from && <span> · {e.from}</span>}
          </p>
        </div>
        <select
          value={e.status}
          onChange={(ev) => mark(ev.target.value as EnquiryStatus)}
          disabled={busy || !sandbox}
          aria-label={`Status of the enquiry from ${e.name}`}
          className="rounded-md border border-line bg-card px-2 py-1 text-sm"
        >
          {ENQUIRY_STATUSES.map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
      </div>

      <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        {e.email && <Info icon={<Mail className="h-3.5 w-3.5" />} label="Email"><a href={`mailto:${e.email}`} className="break-all text-accent hover:underline">{e.email}</a></Info>}
        {e.phone && <Info icon={<Phone className="h-3.5 w-3.5" />} label="Phone"><a href={`tel:${e.phone}`} className="num text-accent hover:underline">{e.phone}</a></Info>}
        {e.service && <Info icon={<FileText className="h-3.5 w-3.5" />} label="Service">{e.service}</Info>}
        {e.address && <Info icon={<MapPin className="h-3.5 w-3.5" />} label="Address">{e.address}</Info>}
        {e.clientName && <Info icon={<UserRound className="h-3.5 w-3.5" />} label="Client">{e.clientName}</Info>}
      </dl>
      {e.message && <p className="mt-3 whitespace-pre-line break-words text-sm">{e.message}</p>}
      {e.details && <p className="mt-2 whitespace-pre-line break-words rounded-md bg-ink/[0.03] px-3 py-2 text-sm text-muted">{e.details}</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        {mailto && (
          <a href={mailto} className={action} onClick={() => e.status === "opt_eq_new" && mark("opt_eq_replied")}>
            <Mail className="h-3.5 w-3.5" /> Reply
          </a>
        )}
        {e.phone && (
          <a href={`tel:${e.phone}`} className={action}>
            <Phone className="h-3.5 w-3.5" /> Call
          </a>
        )}
        {tools.quote && opener && (
          <button type="button" className={action} disabled={busy} onClick={() => opener.form({ table: tools.quote!.table, ...prefill(tools.quote!.customer), after: () => mark("opt_eq_quoted") })}>
            <FileText className="h-3.5 w-3.5" /> Create {tools.quote.label.toLowerCase()}
          </button>
        )}
        {tools.booking?.url ? (
          <a href={tools.booking.url} target="_blank" rel="noopener noreferrer" className={action}>
            <CalendarPlus className="h-3.5 w-3.5" /> Book
          </a>
        ) : (
          tools.booking?.table &&
          opener && (
            <button type="button" className={action} disabled={busy} onClick={() => opener.form({ table: tools.booking!.table!, ...prefill(tools.booking!.client), after: () => mark("opt_eq_booked") })}>
              <CalendarPlus className="h-3.5 w-3.5" /> Book
            </button>
          )
        )}
        {e.clientId && tools.clients && opener && (
          <button type="button" className={action} onClick={() => opener.go(tools.clients!.table, e.clientId!)}>
            <UserRound className="h-3.5 w-3.5" /> Open client
          </button>
        )}
        {!e.clientId && tools.clients?.name && sandbox && (
          <button type="button" className={action} disabled={busy} onClick={linkClient}>
            <UserPlus className="h-3.5 w-3.5" /> Add as client
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-sm text-bad" role="alert">{error}</p>}
    </li>
  );
}

function Info({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <dt className="flex shrink-0 items-center text-faint" aria-label={label} title={label}>{icon}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}
