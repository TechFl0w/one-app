"use client";

import { AlertTriangle, X } from "lucide-react";
import { Needle, StitchedTick, Unpick } from "@/components/brand/SewingIcons";
import { Dialog } from "./Dialog";
import { useEdit } from "./EditProvider";

/** "Edit" button for page headers. */
export function EditButton() {
  const { editing, start } = useEdit();
  if (editing) return null;
  return (
    <button type="button" className="btn-ghost" onClick={start}>
      <Needle className="h-4 w-4" /> Edit
    </button>
  );
}

/** Sticky bar while editing: pending count, Discard, Done. Plus confirm dialog and toasts. */
export function EditChrome({ extra }: { extra?: React.ReactNode }) {
  const { editing, pending, busy, discard, save, error, clearError, confirm, cancelConfirm, undo, lastSaved, dismissSaved, local } = useEdit();

  return (
    <>
      {editing && (
        <div className="sticky top-0 z-20 -mx-4 -mt-6 mb-6 md:-mt-8 flex flex-wrap items-center gap-2 border-b border-line bg-card/95 px-4 py-2.5 backdrop-blur md:-mx-8 md:px-8">
          <span className="mr-auto text-sm font-semibold">
            Editing{" "}
            <span className="font-normal text-muted">
              · {pending === 0 ? "no changes yet" : <><span className="num">{pending}</span> change{pending === 1 ? "" : "s"}</>}
              {local && " · demo: kept in this browser"}
            </span>
          </span>
          {extra}
          <button type="button" className="btn-ghost" onClick={discard} disabled={busy}>Discard</button>
          <button type="button" className="btn-primary" onClick={() => save(false)} disabled={busy}>
            {busy ? "Saving…" : "Done"}
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="fixed bottom-4 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 items-start gap-3 rounded-lg border border-red-200 bg-card px-4 py-3 text-sm shadow-pop">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
          <p className="flex-1 text-red-800">{error}</p>
          <button type="button" onClick={clearError} className="rounded-md p-0.5 hover:bg-ground" aria-label="Dismiss"><X className="h-4 w-4 text-muted" /></button>
        </div>
      )}

      {lastSaved && !editing && !error && (
        <div role="status" className="fixed bottom-4 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 items-center gap-3 rounded-lg border border-line bg-card py-2 pl-4 pr-2 text-sm shadow-pop">
          <StitchedTick className="h-4 w-4 shrink-0 text-thread" />
          <span className="min-w-0 flex-1 truncate">Sewn in · <span className="text-muted">{lastSaved.summary}</span></span>
          <button type="button" className="btn-ghost px-3 py-1.5" onClick={() => undo(false)} disabled={busy}>
            <Unpick className="h-4 w-4" /> Undo
          </button>
          <button type="button" onClick={dismissSaved} className="rounded-md p-1.5 hover:bg-ground" aria-label="Dismiss"><X className="h-4 w-4 text-muted" /></button>
        </div>
      )}

      <Dialog open={!!confirm} onClose={cancelConfirm} title="Please confirm" size="sm">
        <p className="mb-3 text-sm text-muted">
          {confirm?.purpose === "undo" ? "Undoing this will:" : "These changes can affect your data or automations:"}
        </p>
        <ul className="mb-5 list-disc space-y-1 pl-5 text-sm">
          {confirm?.items.map((i) => <li key={i}>{i}</li>)}
        </ul>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={cancelConfirm}>Go back</button>
          <button type="button" className="btn-primary" onClick={() => (confirm?.purpose === "undo" ? undo(true) : save(true))} disabled={busy}>
            Yes, {confirm?.purpose === "undo" ? "undo" : "save"}
          </button>
        </div>
      </Dialog>
    </>
  );
}
