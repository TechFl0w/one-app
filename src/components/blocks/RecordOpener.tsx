"use client";

import { createContext, useContext, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Needle } from "@/components/brand/SewingIcons";
import { useEdit } from "@/components/edit/EditProvider";
import { useSandbox } from "@/components/sandbox/SandboxProvider";
import { RecordDialog, type RecordFormRequest } from "@/components/sandbox/RecordDialog";
import type { SandboxRecord } from "@/sandbox/protocol";
import { sandboxSchema } from "@/sandbox/schema";
import { opensAsPage, recordPath } from "@/engine/recordPage";
import { staffBookingStatus } from "@/engine/bookingFill";
import { asFiles, filesSupported } from "@/components/sandbox/files";
import { MediaGallery, MediaUploader } from "@/components/media/Media";
import { DocumentEditor, type DocumentEditorRequest } from "@/components/documents/DocumentEditor";
import { editableDocument } from "@/engine/documentDraft";
import { readScopeCookie } from "./ScopeBar";

/**
 * The record pop-up for standard blocks: click a row to edit or delete it, "Add" to create one.
 * Same form as generated screens use (openRecordForm), so every table works the same way.
 */
type Opener = { go: (table: string, recordId: string) => void; form: (r: RecordFormRequest) => void };
const Ctx = createContext<Opener | null>(null);

/** Open a record, or the add/edit form (its `after` runs once a record was saved). Null outside the app. */
export const useRecordOpener = () => useContext(Ctx);

export function RecordOpenerProvider({ children }: { children: React.ReactNode }) {
  const sandbox = useSandbox();
  const { blueprint } = useEdit();
  const router = useRouter();
  const [request, setRequest] = useState<RecordFormRequest | null>(null);
  // New quotes and invoices (and "Edit quote") open the editor with lines and totals.
  const [docRequest, setDocRequest] = useState<(DocumentEditorRequest & { after?: (saved: SandboxRecord) => void }) | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  // The page reloads its lists after a save; until the new row is on screen the toast says so.
  const [refreshing, startRefresh] = useTransition();
  if (!sandbox) return <>{children}</>;
  // A record opens its own page (everything about it in one place); small things open a pop-up.
  const opener: Opener = {
    go: (table, recordId) => (opensAsPage(blueprint, table) ? router.push(recordPath(sandbox.basePath, table, recordId)) : setRequest({ table, recordId })),
    form: (r) => {
      const def = !r.fields ? editableDocument(blueprint, r.table) : undefined;
      if (def && (!r.recordId || r.document)) return setDocRequest({ def, recordId: r.recordId, defaults: r.defaults, after: r.after });
      // A booking staff add is booked, not a request waiting for approval.
      const booked = !r.recordId ? staffBookingStatus(blueprint, r.table) : undefined;
      setRequest(booked ? { ...r, defaults: { ...booked, ...r.defaults } } : r);
    },
  };
  const toastFor = (text: string) => {
    setToast(text);
    setTimeout(() => setToast(null), 3000);
  };
  return (
    <Ctx.Provider value={opener}>
      {children}
      <RecordDialog
        request={request}
        schema={sandboxSchema(blueprint)}
        bridge={sandbox.bridge}
        onDone={(saved, deleted) => {
          const editing = !!request?.recordId;
          if (saved) request?.after?.(saved);
          const onItsPage = deleted && request?.recordId && typeof window !== "undefined" && window.location.pathname.endsWith(`/r/${request.table}/${request.recordId}`);
          setRequest(null);
          if (saved || deleted) {
            setToast(deleted ? "Deleted" : editing ? "Saved" : "Added");
            setTimeout(() => setToast(null), 3000);
            if (onItsPage) router.back();
            else startRefresh(() => router.refresh());
          }
        }}
      />
      <DocumentEditor
        request={docRequest}
        blueprint={blueprint}
        schema={sandboxSchema(blueprint)}
        bridge={sandbox.bridge}
        onDone={(saved, created) => {
          const def = docRequest?.def;
          if (saved) docRequest?.after?.(saved);
          setDocRequest(null);
          if (!saved || !def) return;
          toastFor(created ? `${def.label} saved as a draft` : "Saved");
          // A new one opens its page, where it's sent from.
          if (created) router.push(recordPath(sandbox.basePath, def.table, saved.id));
          else startRefresh(() => router.refresh());
        }}
      />
      {toast && <p role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-md bg-ink px-4 py-2 text-sm text-ground shadow-pop">{toast}{refreshing && <span className="opacity-70"> · updating…</span>}</p>}
    </Ctx.Provider>
  );
}

/** A table row that opens its record. */
export function RecordRowLink({ table, recordId, children }: { table: string; recordId: string; children: React.ReactNode }) {
  const open = useContext(Ctx);
  if (!open) return <tr className="hover:bg-ink/[0.025]">{children}</tr>;
  return (
    <tr
      className="cursor-pointer hover:bg-ink/[0.025] focus-visible:bg-ink/[0.04] focus-visible:outline-none"
      tabIndex={0}
      onClick={() => open.go(table, recordId)}
      onKeyDown={(e) => e.key === "Enter" && open.go(table, recordId)}
    >
      {children}
    </tr>
  );
}

/**
 * "Add" for a block's table (on a record page, prefilled with the link to that record). `scope`:
 * the build site (or unit, project) picked above the list is filled in too, read at the tap.
 */
export function AddRecordButton({ table, label, defaults, fields, big, scope, text, short, secondary }: { table: string; label: string; defaults?: Record<string, unknown>; fields?: string[]; big?: boolean; scope?: { field: string; cookie: string }; text?: string; /** On a phone, in place of text. */ short?: string; secondary?: boolean }) {
  const open = useContext(Ctx);
  if (!open) return null;
  const go = () => {
    const picked = scope ? readScopeCookie(scope.cookie) : undefined;
    const all = { ...(picked ? { [scope!.field]: picked } : {}), ...defaults };
    open.form({ table, ...(Object.keys(all).length ? { defaults: all } : {}), ...(fields?.length ? { fields } : {}) });
  };
  if (big)
    return (
      <button type="button" className={`${secondary ? "btn-ghost" : "btn-primary"} shrink-0`} onClick={go} aria-label={text ?? `New ${label}`}>
        <Plus className="h-4 w-4" />
        {short ? (
          <>
            <span className="sm:hidden">{short}</span>
            <span className="hidden sm:inline">{text ?? `New ${label}`}</span>
          </>
        ) : (
          (text ?? `New ${label}`)
        )}
      </button>
    );
  return (
    <button type="button" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-accent hover:bg-accent-tint" onClick={go} aria-label={text ?? `Add ${label}`}>
      <Plus className="h-3.5 w-3.5" /> {text ?? "Add"}
    </button>
  );
}

/** Any list item, card or calendar entry that opens its record (rendered as the given element). */
export function OpenRecord({
  table,
  recordId,
  as: Tag = "div",
  className = "",
  style,
  title,
  children,
}: {
  table: string;
  recordId: string;
  as?: "li" | "article" | "div";
  className?: string;
  style?: React.CSSProperties;
  title?: string;
  children: React.ReactNode;
}) {
  const open = useContext(Ctx);
  if (!open) return <Tag className={className} style={style} title={title}>{children}</Tag>;
  return (
    <Tag
      className={`${className} cursor-pointer focus-visible:outline-2 focus-visible:outline-accent`}
      style={style}
      title={title}
      role="button"
      tabIndex={0}
      onClick={() => open.go(table, recordId)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open.go(table, recordId);
        }
      }}
    >
      {children}
    </Tag>
  );
}

/** Edit (and delete) the record a record page is about. */
export function EditRecordButton({ table, recordId, label = "Edit", document }: { table: string; recordId: string; label?: string; document?: boolean }) {
  const open = useContext(Ctx);
  if (!open) return null;
  return (
    <button type="button" className="btn-ghost shrink-0 px-3 py-1.5 text-sm" onClick={() => open.form({ table, recordId, ...(document ? { document: true } : {}) })}>
      <Needle className="h-3.5 w-3.5" /> {label}
    </button>
  );
}

/**
 * A file field on a record page: its photos and videos, with adding right there — drop, paste or
 * tap, no edit form. Each change saves straight away.
 */
export function RecordFile({ table, recordId, field, file, label, multiple }: { table: string; recordId: string; field: string; file: unknown; label: string; multiple?: boolean }) {
  const sandbox = useSandbox();
  const router = useRouter();
  const [local, setLocal] = useState<{ from: unknown; value: unknown } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // What we just saved, until the page brings the record back with it.
  const value = local && local.from === file ? local.value : file;
  const setValue = (v: unknown) => setLocal({ from: file, value: v });
  if (!sandbox) return null;
  if (!filesSupported(sandbox.bridge))
    return (
      <div className="min-w-0">
        <p className="mb-1.5 text-xs text-muted">{label}</p>
        {asFiles(value).length ? <MediaGallery value={value} bridge={sandbox.bridge} label={label} size={multiple ? "h-28 w-28" : "h-40 w-56"} /> : <p className="rounded-lg border border-dashed border-line px-4 py-5 text-center text-sm text-muted">Photos and videos go here — drop, paste or snap them (not in the demo).</p>}
      </div>
    );
  const save = async (v: unknown) => {
    setValue(v);
    setError(null);
    const r = await sandbox.bridge.update(table, recordId, { [field]: v });
    if (!r.ok) setError(r.error);
    else router.refresh();
  };
  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-xs text-muted">{label}</p>
      <MediaUploader bridge={sandbox.bridge} table={table} field={field} value={value} multiple={multiple} onChange={(v) => void save(v)} />
      {error && <p className="mt-1 text-sm text-red-700">{error}</p>}
    </div>
  );
}
