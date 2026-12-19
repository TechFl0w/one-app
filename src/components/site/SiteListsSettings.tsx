"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Dialog } from "@/components/edit/Dialog";
import type { SiteList } from "@/schema/blueprint";

export type ListTable = { id: string; label: string; /** The record's name field: always shown, as `name`. */ primary?: string; fields: { id: string; label: string; type: string; options?: { id: string; label: string }[] }[] };
type Save = (prevKey: string | null, list: SiteList | null) => Promise<{ ok?: boolean; message?: string }>;

/** Field types a list can show (engine/siteLists isShowable): people, formulas and rollups stay in the app. */
const SHOWABLE = new Set(["text", "long_text", "number", "money", "date", "datetime", "checkbox", "phone", "email", "hours", "choice", "status", "link", "file"]);
/** Fields that are usually private: not ticked for the owner, and marked so they think twice. */
const PRIVATE = new Set(["phone", "email"]);

const keyFrom = (label: string) =>
  label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "t_$1")
    .slice(0, 30) || "list";

/**
 * Website › Settings › Shown on the website: the tables the website reads live. The owner keeps
 * practitioners, fees or a menu in the app, picks which fields go public and which records show
 * (a "Show on website" tick box), and every edit in the app shows on the site.
 */
export function SiteListsSettings({ lists, tables, shown, save }: { lists: SiteList[]; tables: ListTable[]; shown: Record<string, number>; save: Save }) {
  const [editing, setEditing] = useState<{ prevKey: string | null; list: SiteList } | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const tableOf = (id: string) => tables.find((t) => t.id === id);
  const fresh = (): SiteList => {
    const t = tables.find((x) => !lists.some((l) => l.table === x.id)) ?? tables[0];
    return defaultsFor(t, lists);
  };
  const run = (prevKey: string | null, list: SiteList | null, done: string) =>
    start(async () => {
      const r = await save(prevKey, list);
      setMessage({ ok: !!r.ok, text: r.message ?? (r.ok ? done : "Couldn’t save.") });
      if (r.ok) {
        setEditing(null);
        router.refresh();
      }
    });

  return (
    <div className="card">
      <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">Shown on the website</h2>
          <p className="mt-0.5 text-[13px] text-muted">Keep practitioners, fees, a menu or products in the app, and your website shows them as they are. Change a price or a bio in the app and the website changes with it. Only the fields you tick here are public.</p>
        </div>
        {tables.length > 0 && (
          <button type="button" className="btn-primary shrink-0" onClick={() => { setMessage(null); setEditing({ prevKey: null, list: fresh() }); }}>
            <Plus className="h-4 w-4" /> Show a table
          </button>
        )}
      </div>
      {lists.length ? (
        <ul className="divide-y divide-line">
          {lists.map((l) => {
            const t = tableOf(l.table);
            const showField = t?.fields.find((f) => f.id === l.show?.field);
            const rule = !l.show ? "every record" : showField?.type === "checkbox" ? `records with “${showField.label}” ticked` : showField ? `records where ${showField.label} is ${(l.show.options ?? []).map((o) => showField.options?.find((x) => x.id === o)?.label ?? o).join(" or ")}` : "every record";
            return (
              <li key={l.key} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-ink">{t?.label ?? "A table that was removed"}</p>
                  <p className="mt-0.5 text-[13px] text-muted">
                    {shown[l.key] !== undefined ? `${shown[l.key]} shown now · ` : ""}
                    {rule}
                  </p>
                  <p className="mt-1 text-[12px] text-faint">
                    Shows: {["Name", ...l.fields.map((id) => t?.fields.find((f) => f.id === id)?.label).filter(Boolean)].join(", ")}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button type="button" className="btn-ghost px-3 py-1.5 text-sm" disabled={!t} onClick={() => { setMessage(null); setEditing({ prevKey: l.key, list: structuredClone(l) }); }}>Edit</button>
                  <button type="button" className="btn-ghost px-3 py-1.5 text-sm text-bad" disabled={pending} onClick={() => { if (confirm(`Stop showing ${t?.label ?? "this table"} on the website? Pages that show it go empty there until you show it again.`)) run(l.key, null, "Stopped showing it."); }}>Stop showing</button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-4 py-6 text-sm text-muted">Nothing yet. Show a table, then ask the assistant to put it on a page (“list the fees by practitioner on the Prices page”).</p>
      )}
      {message && !editing && (
        <p role={message.ok ? "status" : "alert"} className={`m-4 rounded-md px-3 py-2 text-sm ${message.ok ? "bg-accent-tint text-accent" : "bg-bad/10 text-bad"}`}>{message.text}</p>
      )}
      <Dialog open={!!editing} onClose={() => setEditing(null)} title={editing?.prevKey ? `Edit ${tableOf(editing.list.table)?.label ?? "list"}` : "Show a table on the website"}>
        {editing && (
          <ListForm
            key={editing.prevKey ?? "new"}
            list={editing.list}
            isNew={!editing.prevKey}
            tables={tables}
            taken={lists.filter((l) => l.key !== editing.prevKey).map((l) => l.key)}
            pending={pending}
            error={message && !message.ok ? message.text : null}
            onSave={(list) => run(editing.prevKey, list, "Saved. The website shows it now.")}
            onCancel={() => setEditing(null)}
          />
        )}
      </Dialog>
    </div>
  );
}

/** The field that names a record (shown as its name): the table's own, else its first text field. */
const nameOf = (t: ListTable) => t.primary ?? t.fields.find((f) => f.type === "text")?.id;

/** A new list for a table: its first few showable fields, and a "Show on website" tick box when it has one. */
function defaultsFor(t: ListTable | undefined, lists: SiteList[]): SiteList {
  if (!t) return { key: "list", table: "tbl_x", fields: [] };
  const taken = new Set(lists.map((l) => l.key));
  let key = keyFrom(t.label);
  for (let i = 2; taken.has(key); i++) key = `${keyFrom(t.label).slice(0, 27)}_${i}`;
  const onSite = t.fields.find((f) => f.type === "checkbox" && /web|site|publish|public/i.test(f.label));
  const fields = t.fields.filter((f) => SHOWABLE.has(f.type) && !PRIVATE.has(f.type) && f.id !== onSite?.id && f.id !== nameOf(t)).slice(0, 12).map((f) => f.id);
  return { key, table: t.id, fields, ...(onSite ? { show: { field: onSite.id } } : {}) };
}

function ListForm({ list: start, isNew, tables, taken, pending, error, onSave, onCancel }: {
  list: SiteList;
  isNew: boolean;
  tables: ListTable[];
  taken: string[];
  pending: boolean;
  error: string | null;
  onSave: (list: SiteList) => void;
  onCancel: () => void;
}) {
  const [list, setList] = useState<SiteList>(start);
  const t = tables.find((x) => x.id === list.table);
  // The name always shows (as the record's name), so it isn't a choice here.
  const fields = useMemo(() => (t ? t.fields.filter((f) => SHOWABLE.has(f.type) && f.id !== nameOf(t)) : []), [t]);
  const showFields = (t?.fields ?? []).filter((f) => f.type === "checkbox" || f.type === "choice" || f.type === "status");
  const showField = t?.fields.find((f) => f.id === list.show?.field);
  const keyTaken = taken.includes(list.key);
  const noOptions = showField && showField.type !== "checkbox" && !(list.show?.options ?? []).length;
  const toggle = (id: string) => setList((l) => ({ ...l, fields: l.fields.includes(id) ? l.fields.filter((x) => x !== id) : [...l.fields, id] }));

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!keyTaken && !noOptions) onSave({ ...list, fields: fields.filter((f) => list.fields.includes(f.id)).map((f) => f.id) });
      }}
    >
      {isNew && (
        <div>
          <label className="label" htmlFor="sl-table">Table</label>
          <select id="sl-table" className="input" value={list.table} onChange={(e) => setList(defaultsFor(tables.find((x) => x.id === e.target.value), taken.map((k) => ({ key: k, table: "", fields: [] }))))}>
            {tables.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </div>
      )}
      <fieldset>
        <legend className="label">What visitors see</legend>
        <p className="mb-2 text-[12px] text-faint">The name always shows. Leave private things unticked: they stay in the app.</p>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {fields.map((f) => (
            <label key={f.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={list.fields.includes(f.id)} onChange={() => toggle(f.id)} className="h-4 w-4 accent-[var(--accent)]" />
              <span>
                {f.label}
                {PRIVATE.has(f.type) && <span className="ml-1 text-[12px] text-faint">(private?)</span>}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label className="label" htmlFor="sl-show">Which records show</label>
        <select
          id="sl-show"
          className="input"
          value={list.show?.field ?? ""}
          onChange={(e) => setList((l) => {
            const { show: _old, ...rest } = l;
            void _old;
            return e.target.value ? { ...rest, show: { field: e.target.value } } : rest;
          })}
        >
          <option value="">All of them</option>
          {showFields.map((f) => <option key={f.id} value={f.id}>{f.type === "checkbox" ? `Only with “${f.label}” ticked` : `Only by ${f.label}`}</option>)}
        </select>
        {showField && showField.type !== "checkbox" && (
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5">
            {(showField.options ?? []).map((o) => (
              <label key={o.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={(list.show?.options ?? []).includes(o.id)}
                  onChange={() => setList((l) => {
                    const now = l.show?.options ?? [];
                    return { ...l, show: { field: showField.id, options: now.includes(o.id) ? now.filter((x) => x !== o.id) : [...now, o.id] } };
                  })}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                {o.label}
              </label>
            ))}
          </div>
        )}
        {showField?.type === "checkbox" && <p className="mt-1 text-[12px] text-faint">Untick “{showField.label}” on a record to take it off the website; tick it to put it back.</p>}
      </div>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_140px]">
        <div>
          <label className="label" htmlFor="sl-sort">Order</label>
          <select
            id="sl-sort"
            className="input"
            value={list.sort?.field ?? ""}
            onChange={(e) => setList((l) => {
              const { sort: _old, ...rest } = l;
              void _old;
              return e.target.value ? { ...rest, sort: { field: e.target.value, ...(l.sort?.dir ? { dir: l.sort.dir } : {}) } } : rest;
            })}
          >
            <option value="">By name</option>
            {fields.filter((f) => f.type !== "long_text" && f.type !== "file" && f.type !== "hours").map((f) => <option key={f.id} value={f.id}>By {f.label}</option>)}
          </select>
        </div>
        {list.sort && (
          <div>
            <label className="label" htmlFor="sl-dir">Direction</label>
            <select id="sl-dir" className="input" value={list.sort.dir ?? "asc"} onChange={(e) => setList((l) => ({ ...l, sort: { field: l.sort!.field, ...(e.target.value === "desc" ? { dir: "desc" as const } : {}) } }))}>
              <option value="asc">Low to high</option>
              <option value="desc">High to low</option>
            </select>
          </div>
        )}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted">Name in website code</summary>
        <input aria-label="Name in website code" className="input num mt-2" value={list.key} onChange={(e) => setList((l) => ({ ...l, key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 31) }))} />
        <p className="mt-1 text-[12px] text-faint">Website sections read it as lists.{list.key}. Changing it breaks sections that use the old name.</p>
      </details>
      {keyTaken && <p role="alert" className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">Another table already uses the name {list.key}.</p>}
      {noOptions && <p role="alert" className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">Pick which {showField!.label} options show.</p>}
      {error && <p role="alert" className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}
      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>
        <button className="btn-primary" disabled={pending || keyTaken || !!noOptions || !/^[a-z][a-z0-9_]{0,30}$/.test(list.key)}>{pending ? "Saving…" : isNew ? "Show it" : "Save"}</button>
      </div>
    </form>
  );
}
