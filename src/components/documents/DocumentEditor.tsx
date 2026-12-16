"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Dialog } from "@/components/edit/Dialog";
import { Select } from "@/components/ui/Select";
import { DatePicker } from "@/components/ui/DatePicker";
import { formatMoney } from "@/components/blocks/format";
import { labelOf, newRecordDefaults } from "@/components/sandbox/RecordDialog";
import type { SandboxBridge, SandboxRecord, SandboxSchema } from "@/sandbox/protocol";
import { unwrap } from "@/sandbox/result";
import type { Blueprint, DocumentDef } from "@/schema/blueprint";
import { catalogTables, draftTotals, headerFields, keepLine, lineChanges, usedBefore, type CatalogItem, type DraftLine } from "@/engine/documentDraft";
import { belongsTo, impliedParent, parentFieldOf } from "@/engine/hierarchy";
import { singular } from "@/lib/words";

/**
 * Making or changing a quote / invoice in one place: who it's for, what it's for, and its lines —
 * picked from the price list, rates, services or lines used before, or typed — with the subtotal,
 * tax and total adding up as you type. The number, sent and accepted dates fill in by themselves.
 */
export interface DocumentEditorRequest {
  def: DocumentDef;
  recordId?: string;
  defaults?: Record<string, unknown>;
}

export function DocumentEditor({ request, blueprint, schema, bridge, onDone }: { request: DocumentEditorRequest | null; blueprint: Blueprint; schema: SandboxSchema; bridge: SandboxBridge; onDone: (saved: SandboxRecord | null, created?: boolean) => void }) {
  const label = request?.def.label ?? "";
  return (
    <Dialog open={!!request} onClose={() => onDone(null)} title={request ? (request.recordId ? `Edit ${label.toLowerCase()}` : `New ${label.toLowerCase()}`) : ""} size="lg">
      {request && <Editor key={`${request.def.id}:${request.recordId ?? "new"}`} request={request} blueprint={blueprint} schema={schema} bridge={bridge} onDone={onDone} />}
    </Dialog>
  );
}

type Opt = { value: string; label: string };
let lineKey = 0;
type Row = DraftLine & { key: number };
const row = (l: Partial<DraftLine> = {}): Row => ({ key: ++lineKey, description: "", qty: 1, price: 0, ...l });
const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);

function Editor({ request, blueprint: bp, schema, bridge, onDone }: { request: DocumentEditorRequest; blueprint: Blueprint; schema: SandboxSchema; bridge: SandboxBridge; onDone: (saved: SandboxRecord | null, created?: boolean) => void }) {
  const def = request.def;
  const L = def.lines;
  const table = schema.tables.find((t) => t.id === def.table)!;
  const lineTable = schema.tables.find((t) => t.id === L.table)!;
  const fields = useMemo(() => headerFields(bp, def), [bp, def]);
  const catalogs = useMemo(() => catalogTables(bp, def), [bp, def]);
  const unitField = L.unit ? lineTable.fields.find((f) => f.id === L.unit) : undefined;
  const rateField = catalogs.find((c) => c.viaRate)?.viaRate;
  const currency = bp.business.currency ?? "CAD";
  const money = (n: number) => formatMoney(n, currency);

  const [recordId, setRecordId] = useState(request.recordId);
  const [values, setValues] = useState<Record<string, unknown> | null>(request.recordId ? null : { ...(def.taxRate && bp.business.taxRate != null ? { [def.taxRate]: bp.business.taxRate } : {}), ...(request.defaults ?? {}) });
  const [lines, setLines] = useState<Row[]>(request.recordId ? [] : [row()]);
  const [before, setBefore] = useState<DraftLine[]>([]);
  // The tax rate as saved, to tell an amount change from a first save.
  const [savedTax, setSavedTax] = useState<number | null>(null);
  const [links, setLinks] = useState<Record<string, SandboxRecord[]>>({});
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    let live = true;
    const go = async () => {
      if (request.recordId) {
        const [rec, ls] = await Promise.all([
          bridge.get(def.table, request.recordId).then(unwrap),
          bridge.list({ table: L.table, filters: [{ field: L.via, op: "eq", value: request.recordId }], sort: [{ field: "_created_at", dir: "asc" }], limit: 200 }).then(unwrap),
        ]);
        if (!live) return;
        const saved = ls.records.map((r) => ({ id: r.id, description: String(r.data[L.description] ?? ""), qty: num(r.data[L.qty!]), price: num(r.data[L.price!]), unit: L.unit && r.data[L.unit] ? String(r.data[L.unit]) : undefined }));
        setValues(rec.data);
        if (def.taxRate) setSavedTax(num(rec.data[def.taxRate]));
        setBefore(saved);
        setLines(saved.length ? saved.map((l) => row(l)) : [row()]);
      }
    };
    go().catch((e) => live && setError(e instanceof Error ? e.message : "Couldn’t load"));
    // Who and what it's for: the records each link can point to.
    for (const to of [...new Set(fields.filter((f) => f.type === "link" && "to" in f && f.to).map((f) => (f as { to: string }).to))])
      bridge.list({ table: to, limit: 500 }).then(unwrap).then((r) => live && setLinks((x) => ({ ...x, [to]: r.records })), () => {});
    // Ready-made lines: rates, services, products… then what was quoted before.
    (async () => {
      const items: CatalogItem[] = [];
      for (const c of catalogs) {
        const r = await bridge.list({ table: c.table, limit: 300 });
        if (!r.ok) continue;
        for (const rec of r.value.records) {
          const name = rec.data[c.name];
          const price = Number(rec.data[c.price]);
          if (typeof name !== "string" || !name.trim() || !Number.isFinite(price)) continue;
          items.push({ key: `${c.table}:${rec.id}`, label: name, price, source: c.label, ...(c.viaRate ? { rate: rec.id, unit: unitField?.options?.find((o) => o.label === "hr")?.id, group: lineTable.fields.find((f) => f.id === L.group)?.options?.find((o) => o.label === c.group)?.id } : {}) });
        }
      }
      const used = await bridge.list({ table: L.table, sort: [{ field: "_created_at", dir: "desc" }], limit: 300 });
      if (used.ok) items.push(...usedBefore(used.value.records.map((r) => ({ description: r.data[L.description], price: r.data[L.price!], unit: L.unit ? r.data[L.unit] : undefined, createdAt: r.createdAt }))).filter((u) => !items.some((i) => i.label.toLowerCase() === u.label.toLowerCase())));
      if (live) setCatalog(items);
    })().catch(() => {});
    return () => {
      live = false;
    };
    // Loads once per opened editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const taxRate = def.taxRate ? num(values?.[def.taxRate]) : 0;
  const totals = draftTotals(lines, taxRate);
  const set = (id: string, v: unknown) => setValues((x) => ({ ...(x ?? {}), [id]: v }));
  const setLine = (key: number, patch: Partial<DraftLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const addItem = (key: string) => {
    const it = catalog.find((c) => c.key === key);
    if (!it) return;
    setLines((ls) => {
      const blank = ls.find((l) => !l.description.trim() && !l.id);
      const line = { description: it.label, price: it.price, qty: 1, unit: it.unit, rate: it.rate, group: it.group };
      return blank ? ls.map((l) => (l.key === blank.key ? { ...l, ...line } : l)) : [...ls, row(line)];
    });
  };
  /** Typing a description that matches a ready-made item fills its price (once, if none yet). */
  const typed = (key: number, text: string) => {
    const it = catalog.find((c) => c.label.toLowerCase() === text.trim().toLowerCase());
    setLines((ls) => ls.map((l) => (l.key !== key ? l : { ...l, description: text, ...(it && !l.price ? { price: it.price, unit: it.unit ?? l.unit, rate: it.rate, group: it.group } : {}) })));
  };

  const customerTo = (fields.find((f) => f.id === def.customer) as { to?: string } | undefined)?.to;
  const optionsFor = (fid: string, to: string): Opt[] => {
    const t = schema.tables.find((x) => x.id === to);
    const parent = parentFieldOf(schema.tables, to);
    const client = values?.[def.customer];
    const recs = (links[to] ?? []).filter((r) => fid === def.customer || !parent || parent.to !== customerTo || !client || belongsTo(r, parent.id, client));
    return recs.map((r) => ({ value: r.id, label: labelOf(t, r) })).sort((a, b) => a.label.localeCompare(b.label));
  };
  const pickLink = (fid: string, to: string, v: string) => {
    const next: Record<string, unknown> = { [fid]: v || null };
    // Choosing a job or site fills in its client when none is chosen yet.
    const parent = parentFieldOf(schema.tables, to);
    if (parent && fid !== def.customer && parent.to === customerTo && !values?.[def.customer]) {
      const p = impliedParent((links[to] ?? []).find((r) => r.id === v), parent.id);
      if (p) next[def.customer] = p;
    }
    setValues((x) => ({ ...(x ?? {}), ...next }));
  };
  const addCustomer = async (name: string) => {
    const t = schema.tables.find((x) => x.id === customerTo);
    const title = t?.fields.find((f) => f.id === t.primaryField);
    if (!t || !title) return null;
    const r = await bridge.create(t.id, { [title.id]: name });
    if (!r.ok) {
      setError(r.error);
      return null;
    }
    setLinks((x) => ({ ...x, [t.id]: [...(x[t.id] ?? []), r.value] }));
    return r.value.id;
  };

  const lineData = (l: DraftLine, parent: string) => ({
    [L.via]: parent,
    [L.description]: l.description.trim(),
    [L.qty!]: Number(l.qty) || 0,
    [L.price!]: Number(l.price) || 0,
    ...(L.unit && l.unit ? { [L.unit]: l.unit } : {}),
    ...(rateField && l.rate ? { [rateField]: l.rate } : {}),
    ...(L.group && l.group ? { [L.group]: l.group } : {}),
  });

  const save = async (form: FormData, confirmed = false) => {
    if (!values) return;
    setError(null);
    const data: Record<string, unknown> = {};
    for (const f of fields) {
      if (f.type === "link") data[f.id] = values[f.id] ?? null;
      else {
        const raw = form.get(f.id);
        const s = typeof raw === "string" ? raw.trim() : "";
        data[f.id] = !s ? null : f.type === "number" || f.type === "money" ? Number(s) : s;
      }
    }
    if (def.customer && !data[def.customer]) return setError(`Choose who this ${def.label.toLowerCase()} is for.`);
    if (def.title && !data[def.title]) return setError(`Give the ${def.label.toLowerCase()} a short title.`);
    const kept = lines.filter(keepLine);
    if (kept.some((l) => !(Number(l.qty) >= 0))) return setError("Check the quantities: each one is a number of 0 or more.");
    setBusy(true);
    try {
      if (!recordId) {
        const create = Object.fromEntries(Object.entries(newRecordDefaults(table, data)).filter(([, v]) => v !== null));
        const rec = unwrap(await bridge.create(def.table, create));
        setRecordId(rec.id);
        setBefore([]);
        let failed = 0;
        const saved: Row[] = [];
        for (const l of kept) {
          const r = await bridge.create(L.table, lineData(l, rec.id));
          if (r.ok) saved.push({ ...(l as Row), id: r.value.id });
          else failed++;
        }
        if (failed) {
          setBefore(saved);
          setLines((ls) => ls.map((l) => saved.find((s) => s.key === l.key) ?? l));
          setBusy(false);
          return setError(`The ${def.label.toLowerCase()} is saved, but ${failed} line${failed > 1 ? "s" : ""} didn’t save. Check ${failed > 1 ? "them" : "it"} and press Save again.`);
        }
        return onDone(rec, true);
      }
      const ch = lineChanges(before, lines);
      const taxChanged = !!def.taxRate && savedTax !== null && savedTax !== num(data[def.taxRate]) && before.length > 0;
      if ((ch.amounts || taxChanged) && !confirmed) {
        setConfirm(true);
        return setBusy(false);
      }
      const header = unwrap(await bridge.update(def.table, recordId, data, true));
      for (const id of ch.remove) unwrap(await bridge.remove(L.table, id));
      for (const l of ch.update) unwrap(await bridge.update(L.table, l.id!, lineData(l, recordId), true));
      for (const l of ch.add) unwrap(await bridge.create(L.table, lineData(l, recordId)));
      onDone(header);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t save");
      setBusy(false);
    }
  };

  if (!values) return error ? <p className="text-sm text-bad">{error}</p> : <p className="text-sm text-muted">Loading…</p>;
  const unitOpts: Opt[] = (unitField?.options ?? []).map((o) => ({ value: o.id, label: o.label }));
  const grouped = catalog.length > 0;
  const lineCols = unitField ? "sm:grid-cols-[minmax(0,1fr)_4.5rem_5.5rem_6.5rem_6rem_2rem]" : "sm:grid-cols-[minmax(0,1fr)_4.5rem_6.5rem_6rem_2rem]";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save(new FormData(e.currentTarget), confirm);
      }}
      className="space-y-5"
    >
      <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
        {fields.map((f) => {
          const id = `de-${f.id}`;
          const full = f.type === "long_text" || f.id === def.title;
          const req = f.id === def.customer || f.id === def.title || !!f.required;
          const lab = (
            <label className="label" htmlFor={id}>
              {f.label}
              {req && <span className="text-accent"> *</span>}
            </label>
          );
          if (f.type === "link" && "to" in f && f.to)
            return (
              <div key={f.id}>
                {lab}
                <Select
                  id={id}
                  value={String(values[f.id] ?? "")}
                  onChange={(v) => pickLink(f.id, f.to!, String(v))}
                  placeholder={req ? "Choose…" : "—"}
                  options={[...(!req && values[f.id] ? [{ value: "", label: "—" }] : []), ...optionsFor(f.id, f.to)]}
                  searchable
                  {...(f.id === def.customer ? { onAdd: addCustomer, addLabel: singular(schema.tables.find((x) => x.id === f.to)?.label ?? "client").toLowerCase() } : {})}
                />
              </div>
            );
          const str = values[f.id] == null ? "" : String(values[f.id]);
          return (
            <div key={f.id} className={full ? "sm:col-span-2" : undefined}>
              {lab}
              {f.type === "long_text" ? (
                <textarea id={id} name={f.id} rows={2} className="input" defaultValue={str} placeholder={f.id === def.intro ? "What the work covers, in a sentence or two" : undefined} />
              ) : f.type === "date" ? (
                <DatePicker id={id} name={f.id} defaultValue={str.slice(0, 10)} />
              ) : f.type === "number" || f.type === "money" ? (
                <input id={id} name={f.id} type="number" step="any" min={0} inputMode="decimal" className="input" defaultValue={str} onChange={(e) => f.id === def.taxRate && set(f.id, e.target.value === "" ? null : Number(e.target.value))} />
              ) : (
                <input id={id} name={f.id} type="text" className="input" defaultValue={str} placeholder={f.id === def.title ? "e.g. Backyard patio and planting" : undefined} />
              )}
            </div>
          );
        })}
      </div>

      <section aria-label="Lines" className="rounded-lg border border-line">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
          <h3 className="text-sm font-semibold">What’s included</h3>
          {grouped && (
            <div className="w-64 max-w-full">
              <Select
                ariaLabel="Add from your list"
                size="sm"
                value=""
                onChange={(v) => addItem(String(v))}
                placeholder="+ Add from your list"
                searchable
                options={catalog.map((c) => ({ value: c.key, label: c.label, hint: `${money(c.price)} · ${c.source}` }))}
              />
            </div>
          )}
        </div>
        <div className={`hidden gap-2 px-3 pt-2 text-[11px] font-medium uppercase tracking-wide text-faint sm:grid ${lineCols}`}>
          <span>Description</span>
          <span className="text-right">Qty</span>
          {unitField && <span>Unit</span>}
          <span className="text-right">Price</span>
          <span className="text-right">Amount</span>
          <span />
        </div>
        <datalist id="de-items">{catalog.map((c) => <option key={c.key} value={c.label} />)}</datalist>
        <ul className="divide-y divide-line">
          {lines.map((l, i) => (
            <li key={l.key} className={`grid grid-cols-4 items-center gap-2 px-3 py-2 ${lineCols}`}>
              <input aria-label={`Line ${i + 1} description`} list="de-items" className="input col-span-4 sm:col-span-1" placeholder={grouped ? "Type or pick an item" : "e.g. Supply and install 200 A panel"} value={l.description} onChange={(e) => typed(l.key, e.target.value)} />
              <input aria-label={`Line ${i + 1} quantity`} className="input text-right num" type="number" step="any" min={0} inputMode="decimal" value={Number.isNaN(l.qty) ? "" : l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value === "" ? NaN : Number(e.target.value) })} />
              {unitField && <Select ariaLabel={`Line ${i + 1} unit`} size="sm" value={l.unit ?? ""} onChange={(v) => setLine(l.key, { unit: String(v) || undefined })} placeholder="—" options={[{ value: "", label: "—" }, ...unitOpts]} />}
              <input aria-label={`Line ${i + 1} price`} className="input text-right num" type="number" step="0.01" inputMode="decimal" value={Number.isNaN(l.price) ? "" : l.price} onChange={(e) => setLine(l.key, { price: e.target.value === "" ? NaN : Number(e.target.value) })} />
              <span className="num text-right text-sm">{money(Math.round((Number(l.qty) || 0) * (Number(l.price) || 0) * 100) / 100)}</span>
              <button type="button" aria-label={`Remove line ${i + 1}`} className="justify-self-end rounded p-1 text-faint hover:bg-ink/[0.06] hover:text-bad" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [row()]))}>
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-start justify-between gap-4 border-t border-line px-3 py-3">
          <button type="button" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline" onClick={() => setLines((ls) => [...ls, row()])}>
            <Plus className="h-4 w-4" /> Add a line
          </button>
          <dl className="ml-auto grid min-w-48 grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm">
            <dt className="text-muted">Subtotal</dt>
            <dd className="num text-right">{money(totals.subtotal)}</dd>
            {def.taxRate && (
              <>
                <dt className="text-muted">Tax{taxRate ? ` (${taxRate}%)` : ""}</dt>
                <dd className="num text-right">{money(totals.tax)}</dd>
              </>
            )}
            <dt className="font-semibold">Total</dt>
            <dd className="num text-right font-semibold">{money(totals.total)}</dd>
          </dl>
        </div>
      </section>

      {/* Total, questions and errors sit in the footer, so they're seen without scrolling. */}
      <div className="sticky -bottom-4 -mx-5 -mb-4 border-t border-line bg-card px-5 py-3">
        {error && <p className="mb-2 rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}
        {confirm && !busy && (
          <p className="mb-2 rounded-md bg-warn/10 px-3 py-2 text-sm text-ink">
            This changes the amounts on this {def.label.toLowerCase()}. Save the new total of {money(totals.total)}?
          </p>
        )}
        <div className="flex items-center justify-end gap-2">
          <div className="mr-auto min-w-0">
            <p className="text-sm">
              Total <span className="font-mono font-semibold">{money(totals.total)}</span>
            </p>
            {!request.recordId && <p className="text-xs text-muted">Saved as a draft. You send it from the {def.label.toLowerCase()}’s page.</p>}
          </div>
          <button type="button" className="btn-ghost" onClick={() => onDone(null)}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? "Saving…" : confirm ? "Yes, save" : recordId && request.recordId ? "Save" : `Save ${def.label.toLowerCase()}`}</button>
        </div>
      </div>
    </form>
  );
}
