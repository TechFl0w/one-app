"use client";

import { useState, useTransition } from "react";
import { Copy, ExternalLink, Mail, RefreshCw, UserRound } from "lucide-react";
import { useSandbox } from "@/components/sandbox/SandboxProvider";
import { Dialog } from "@/components/edit/Dialog";

/** "Customer portal" on a customer's page: copy, email or open their private link, or replace it. */
export function PortalShare({ table, id, label, hasEmail }: { table: string; id: string; label: string; hasEmail: boolean }) {
  const sandbox = useSandbox();
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmNew, setConfirmNew] = useState(false);
  const [pending, start] = useTransition();
  const getLink = sandbox?.bridge.portalLink;
  const send = sandbox?.bridge.sendPortalLink;
  if (!getLink) return null;
  const show = () => {
    setOpen(true);
    setMsg(null);
    if (!link)
      start(async () => {
        const r = await getLink(table, id);
        if (!r.ok) return setMsg(r.error);
        setLink(r.value);
      });
  };
  const copy = async () => {
    if (!link) return;
    await navigator.clipboard.writeText(link).catch(() => undefined);
    setMsg("Link copied.");
  };
  return (
    <>
      <button type="button" className="btn-ghost ml-auto py-1.5" onClick={show}>
        <UserRound className="h-4 w-4" /> Customer portal
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`${label}’s customer portal`}>
        <div className="grid gap-4">
          <p className="text-sm text-muted">A private page where {label} sees their units and jobs, approves proposed work, pays what they owe and asks for service. Anyone with the link can see it, so send it only to them.</p>
          <div className="flex gap-2">
            <input className="input min-w-0 flex-1 font-mono text-xs" readOnly value={link ?? (pending ? "Making the link…" : "")} aria-label="Portal link" onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn-ghost" disabled={!link} onClick={copy}>
              <Copy className="h-4 w-4" /> Copy
            </button>
          </div>
          {msg && <p className="rounded-md border border-line bg-ground px-3 py-2 text-sm text-muted">{msg}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {send && (
              <button
                type="button"
                className="btn-primary"
                disabled={pending || !hasEmail}
                title={hasEmail ? undefined : "Add their email address first"}
                onClick={() =>
                  start(async () => {
                    setMsg(null);
                    const r = await send(table, id);
                    if (!r.ok) return setMsg(r.error);
                    setLink(r.value.link);
                    setMsg(r.value.emailed ? `Emailed to ${label}.` : (r.value.reason ?? "Not emailed — copy the link and send it another way."));
                  })
                }
              >
                <Mail className="h-4 w-4" /> Email it to them
              </button>
            )}
            {link && (
              <a className="btn-ghost" href={link} target="_blank" rel="noreferrer">
                <ExternalLink className="h-4 w-4" /> See what they see
              </a>
            )}
            {!confirmNew ? (
              <button type="button" className="ml-auto text-sm text-muted hover:underline" onClick={() => setConfirmNew(true)}>
                <RefreshCw className="mr-1 inline h-3.5 w-3.5" /> New link
              </button>
            ) : (
              <span className="ml-auto text-sm">
                The old link stops working.{" "}
                <button
                  type="button"
                  className="font-medium text-red-700 underline"
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      setConfirmNew(false);
                      const r = await getLink(table, id, true);
                      if (!r.ok) return setMsg(r.error);
                      setLink(r.value);
                      setMsg("New link made. The old one no longer works.");
                    })
                  }
                >
                  Make a new link
                </button>{" "}
                <button type="button" className="text-muted underline" onClick={() => setConfirmNew(false)}>
                  Keep it
                </button>
              </span>
            )}
          </div>
          {!hasEmail && <p className="text-xs text-muted">Add an email address to {label} to send the link from here.</p>}
        </div>
      </Dialog>
    </>
  );
}
