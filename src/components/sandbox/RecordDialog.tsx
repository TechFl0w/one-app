"use client";

import { keepTyped } from "@/lib/keepTyped";
import { useEffect, useState } from "react";
import { Dialog } from "@/components/edit/Dialog";
import { Select } from "@/components/ui/Select";
import { DatePicker } from "@/components/ui/DatePicker";
import type { SandboxBridge, SandboxRecord, SandboxSchema } from "@/sandbox/protocol";
import { unwrap } from "@/sandbox/result";
import { MediaUploader } from "@/components/media/Media";
import { AddField, ChoiceInput, HoursInput } from "./FormParts";
import { useEditOptional } from "@/components/edit/editContext";
import { applyChangeSet } from "@/engine/changeSet";
import type { Field as BpField } from "@/schema/blueprint";
import { Check, Scissors } from "lucide-react";
import { singular } from "@/lib/words";
import { belongsTo, impliedParent, narrowings, parentFieldOf } from "@/engine/hierarchy";
import { amountChanges, onlyFirstAmounts } from "@/engine/risk";
import { formatMoney } from "@/components/blocks/format";
import { scanTargets } from "@/engine/plateScan";
import { PlateScan, UnitScan } from "./PlateScan";
export { singular };

type Table = SandboxSchema["tables"][number];
type Field = Table["fields"][number];

export interface RecordFormRequest {
  table: string;
  recordId?: string;
  fields?: string[];
  title?: string;
  submitLabel?: string;
  /** Prefilled values for a new record (e.g. the client you're looking at). */
  defaults?: Record<string, unknown>;
  /** A quote or invoice: open the editor with its lines (not the plain field form). */
  document?: boolean;
  /** Runs once the record was saved (a screen's own follow-up, like marking an enquiry Quoted). */
  after?: (saved: SandboxRecord) => void;
}

const SKIP = new Set(["rollup", "formula"]);
/** The "Yes, save" button's name: its press carries the owner's OK for an amount change. */
const CONFIRM_KEY = "__confirm_amount";
const pad = (n: number) => String(n).padStart(2, "0");
function toLocal(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function labelOf(t: Table | undefined, r: SandboxRecord) {
  const f = t?.fields.find((x) => x.id === t.primaryField) ?? t?.fields.find((x) => x.type === "text");
  const v = f ? r.data[f.id] : undefined;
  if (v == null || v === "") return "Untitled";
  return f?.options?.find((o) => o.id === v)?.label ?? String(v);
}

/** Validates what a frame asked for: known table, known fields. */
export function parseFormRequest(v: unknown, schema: SandboxSchema): RecordFormRequest {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("Invalid form request");
  const o = v as Record<string, unknown>;
  const t = schema.tables.find((x) => x.id === o.table);
  if (!t) throw new Error("Unknown table");
  const text = (x: unknown, max: number) => (typeof x === "string" && x.trim() ? x.slice(0, max) : undefined);
  const fields = Array.isArray(o.fields) ? o.fields.filter((f): f is string => typeof f === "string" && t.fields.some((x) => x.id === f)).slice(0, 40) : undefined;
  const defaults = o.defaults && typeof o.defaults === "object" && !Array.isArray(o.defaults) ? (o.defaults as Record<string, unknown>) : undefined;
  return { table: t.id, recordId: text(o.recordId, 200), fields: fields?.length ? fields : undefined, title: text(o.title, 80), submitLabel: text(o.submitLabel, 40), defaults };
}

/**
 * The add/edit form a generated component opens with openRecordForm(): drawn by Tailor Waves as a
 * real modal over the whole page (a frame can only draw inside its own box).
 */
/**
 * What a new record starts with: each status at its first option, then whatever the screen
 * prefilled — never a calculated field (rollups, formulas, statuses that follow dates or other
 * records), which Tailor Waves works out itself and refuses to have set.
 */
export function newRecordDefaults(t: Table, prefilled?: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of t.fields) if (f.type === "status" && !f.computed && f.options?.length) out[f.id] = f.options[0].id;
  for (const [k, v] of Object.entries(prefilled ?? {})) {
    const f = t.fields.find((x) => x.id === k);
    if (f && !f.computed) out[k] = v;
  }
  return out;
}

export function RecordDialog({ request, schema, bridge, onDone }: { request: RecordFormRequest | null; schema: SandboxSchema; bridge: SandboxBridge; onDone: (saved: SandboxRecord | null, deleted?: boolean) => void }) {
  const t = schema.tables.find((x) => x.id === request?.table);
  // "Edit client" / "New booking": one record, so the table's name in the singular.
  const one = t ? singular(t.label).toLowerCase() : "";
  const title = request?.title ?? (t ? (request?.recordId ? `Edit ${one}` : `New ${one}`) : "");
  // Forms with a few fields or more open wide, fields side by side.
  const wide = (request?.fields?.length ?? t?.fields.filter((f) => !SKIP.has(f.type) && !f.computed).length ?? 0) >= 4;
  return (
    <Dialog open={!!request && !!t} onClose={() => onDone(null)} title={title} size={wide ? "lg" : "md"}>
      {request && t && <Body key={`${request.table}:${request.recordId ?? "new"}`} request={request} table={t} schema={schema} bridge={bridge} onDone={onDone} />}
    </Dialog>
  );
}

function Body({ request, table: t, schema, bridge, onDone }: { request: RecordFormRequest; table: Table; schema: SandboxSchema; bridge: SandboxBridge; onDone: (saved: SandboxRecord | null, deleted?: boolean) => void }) {
  const editing = !!request.recordId;
  const statusDefaults = newRecordDefaults(t, request.defaults);
  const [values, setValues] = useState<Record<string, unknown> | null>(editing ? null : statusDefaults);
  const [links, setLinks] = useState<Record<string, { value: string; label: string }[]>>({});
  const [linkRecs, setLinkRecs] = useState<Record<string, SandboxRecord[]>>({});
  // Link pickers are controlled here so one can narrow another (owner → pets).
  const [linkVals, setLinkVals] = useState<Record<string, string | string[]>>({});
  // Fields filled from a chosen link (a line's price from its rate), still editable.
  const [filled, setFilled] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The amounts a save would change, asked about in the footer (always in view) before saving.
  const [confirmAmount, setConfirmAmount] = useState<ReturnType<typeof amountChanges> | null>(null);
  const [deleting, setDeleting] = useState<"no" | "asking" | "busy">("no");
  const remove = async () => {
    setDeleting("busy");
    const r = await bridge.remove(t.id, request.recordId!);
    if (r.ok) return onDone(null, true);
    setError(r.error);
    setDeleting("no");
  };
  // Fields the owner added from this form ("+ Add field") show up right away.
  const [added, setAdded] = useState<Field[]>([]);
  // …and fields they removed from it disappear right away (the setup change is undoable).
  const edit = useEditOptional();
  const [removing, setRemoving] = useState(false);
  const [askRemove, setAskRemoveState] = useState<Field | null>(null);
  // Why it can't go (another field, a list or an automation uses it), worked out before asking.
  const [blocked, setBlocked] = useState<string | null>(null);
  const setAskRemove = (f: Field | null) => {
    setAskRemoveState(f);
    setBlocked(null);
    if (!f || !edit) return;
    try {
      applyChangeSet(edit.blueprint, { baseVersion: edit.blueprint.version, source: "ui", summary: "check", ops: [{ op: "removeField", tableId: t.id, fieldId: f.id }] }, { confirmed: true });
    } catch (e) {
      // The setup check names what still uses it in plain words; anything else (online booking,
      // documents, the website…) gets a plain reason instead of the technical one.
      const m = e instanceof Error ? e.message : "";
      setBlocked(m.startsWith("That can’t be removed yet: ") ? m.slice("That can’t be removed yet: ".length) : "other parts of your app use it, like online booking or a document. Ask the assistant to remove it — it can change those too.");
    }
  };
  const [gone, setGone] = useState<string[]>([]);
  const [removeBusy, setRemoveBusy] = useState(false);
  const removeField = async (f: Field) => {
    if (!edit) return;
    setRemoveBusy(true);
    setError(null);
    const err = await edit.applyNow([{ op: "removeField", tableId: t.id, fieldId: f.id }], `Remove “${f.label}” from ${t.label}`, { confirmed: true });
    setRemoveBusy(false);
    setAskRemove(null);
    if (err) return setError(`Couldn’t remove “${f.label}”: ${err}`);
    setGone((g) => [...g, f.id]);
  };
  // "Pick several" / "Only one", switched from the form itself: one fee for three practitioners
  // instead of three copies of it. Saved as a setup change (records are converted, undo in Activity).
  const [multi, setMulti] = useState<Record<string, boolean>>({});
  const [askOne, setAskOne] = useState<string | null>(null);
  const [multiBusy, setMultiBusy] = useState<string | null>(null);
  const withMulti = (f: Field): Field => (f.id in multi ? { ...f, multiple: multi[f.id] } : f);
  const bpFieldOf = (id: string) => edit?.blueprint.tables.find((x) => x.id === t.id)?.fields.find((x) => x.id === id);
  const canSwitch = (f: Field) => {
    const bp = bpFieldOf(f.id);
    return !!bp && f.id !== t.primaryField && (bp.type === "link" || (bp.type === "choice" && !("derive" in bp && bp.derive)));
  };
  const setSeveral = async (f: Field, on: boolean) => {
    const bp = bpFieldOf(f.id);
    if (!edit || !bp) return;
    setMultiBusy(f.id);
    setError(null);
    const err = await edit.applyNow([{ op: "updateField", tableId: t.id, field: { ...bp, multiple: on } as BpField }], on ? `Let “${f.label}” hold several` : `Let “${f.label}” hold one`, { confirmed: true });
    setMultiBusy(null);
    setAskOne(null);
    if (err) return setError(`Couldn’t change “${f.label}”: ${err}`);
    setMulti((m) => ({ ...m, [f.id]: on }));
    setLinkVals((v) => {
      if (!(f.id in v)) return v;
      const cur = v[f.id];
      return { ...v, [f.id]: on ? (Array.isArray(cur) ? cur : cur ? [cur] : []) : Array.isArray(cur) ? (cur[0] ?? "") : cur };
    });
  };
  const all = t.fields.filter((f) => !SKIP.has(f.type) && !f.computed && !gone.includes(f.id)).map(withMulti);
  const shown = [
    ...(request.fields ? request.fields.map((id) => all.find((f) => f.id === id)).filter((f): f is Field => !!f) : all),
    ...added.filter((a) => !t.fields.some((f) => f.id === a.id) || request.fields).map(withMulti),
  ].filter((f, i, list) => list.findIndex((x) => x.id === f.id) === i && !gone.includes(f.id));

  const narrow = narrowings(schema.tables, t.id, shown.map((f) => f.id));
  // Units, equipment, machines: "Scan VIN or serial plate" fills the form from a photo.
  const scan = bridge.readPlate && scanTargets(shown.map((f) => ({ id: f.id, label: f.label, type: f.type, ...(f.options ? { options: f.options } : {}) })));
  // A job on a unit (checking it in): "Scan VIN or serial plate" finds the unit, or adds it if it's new.
  const tableOf = (id?: string) => schema.tables.find((x) => x.id === id);
  const unitLink = !scan && bridge.checkInPlate ? shown.find((f) => f.type === "link" && !f.multiple && !!scanTargets((tableOf(f.to)?.fields ?? []).map((x) => ({ id: x.id, label: x.label, type: x.type })))) : undefined;
  const ownerTargets = new Set((tableOf(unitLink?.to)?.fields ?? []).filter((x) => x.type === "link").map((x) => x.to));
  const customerLink = unitLink ? shown.find((f) => f.type === "link" && f.id !== unitLink.id && ownerTargets.has(f.to)) : undefined;
  const asVal = (f: Field, v: unknown): string | string[] => (f.multiple ? (Array.isArray(v) ? v.map(String) : v ? [String(v)] : []) : v == null ? "" : String(v));
  const recOf = (f: Field, id: string) => linkRecs[f.to ?? ""]?.find((r) => r.id === id);
  const linkVal = (f: Field): string | string[] => {
    const own = linkVals[f.id] ?? asVal(f, values?.[f.id]);
    if (editing || (Array.isArray(own) ? own.length : own)) return own;
    // A new record that starts at a place (the build site picked above the list) starts with its owner too.
    for (const [childId, n] of Object.entries(narrow)) {
      if (n.parent !== f.id) continue;
      const child = shown.find((x) => x.id === childId);
      const cv = child ? linkVals[childId] ?? asVal(child, values?.[childId]) : "";
      const one = Array.isArray(cv) ? cv[0] : cv;
      const p = child && one ? impliedParent(recOf(child, one), n.via) : undefined;
      if (p) return f.multiple ? [p] : p;
    }
    return own;
  };
  const setLink = (f: Field, v: string | string[]) => {
    const next: Record<string, string | string[]> = { [f.id]: v };
    // Choosing a pet fills in its owner.
    const up = narrow[f.id];
    const parentF = up && shown.find((x) => x.id === up.parent);
    if (up && parentF && typeof v === "string" && v) {
      const p = impliedParent(recOf(f, v), up.via);
      if (p && linkVal(parentF) !== p) next[parentF.id] = parentF.multiple ? [p] : p;
    }
    // Choosing an owner keeps only their pets — and picks the pet when there's just one.
    for (const [childId, n] of Object.entries(narrow)) {
      if (n.parent !== f.id) continue;
      const child = shown.find((x) => x.id === childId);
      if (!child) continue;
      const fits = (linkRecs[child.to ?? ""] ?? []).filter((r) => belongsTo(r, n.via, v));
      const cur = linkVal(child);
      const keep = (Array.isArray(cur) ? cur : [cur]).filter((id) => id && fits.some((r) => r.id === id));
      if (!keep.length && fits.length === 1 && v && (!Array.isArray(v) || v.length)) next[child.id] = child.multiple ? [fits[0].id] : fits[0].id;
      else next[child.id] = child.multiple ? keep : keep[0] ?? "";
    }
    setLinkVals((x) => ({ ...x, ...next }));
    const picked = typeof v === "string" ? recOf(f, v) : Array.isArray(v) && v[0] ? recOf(f, v[0]) : undefined;
    const fills = Object.fromEntries(shown.filter((x) => x.fill?.from === f.id && picked && picked.data[x.fill.field] != null).map((x) => [x.id, picked!.data[x.fill!.field]]));
    if (Object.keys(fills).length) setFilled((x) => ({ ...x, ...fills }));
  };
  const optionsFor = (f: Field) => {
    const all = links[f.to ?? ""] ?? [];
    const n = narrow[f.id];
    const parentF = n && shown.find((x) => x.id === n.parent);
    if (!n || !parentF) return all;
    const pv = linkVal(parentF);
    const recs = linkRecs[f.to ?? ""] ?? [];
    return all.filter((o) => { const r = recs.find((x) => x.id === o.value); return !r || belongsTo(r, n.via, pv); });
  };
  /** "+ New pet": made with its name (and the owner already chosen), then selected. */
  const addLinked = (f: Field) => async (label: string): Promise<string | null> => {
    const lt = schema.tables.find((x) => x.id === f.to);
    const title = lt?.fields.find((x) => x.id === lt.primaryField);
    if (!lt || !title || !["text", "email", "phone"].includes(title.type)) return null;
    const data: Record<string, unknown> = { [title.id]: label };
    const n = narrow[f.id];
    const parentF = n && shown.find((x) => x.id === n.parent);
    const pv = parentF ? linkVal(parentF) : "";
    if (n && pv && (!Array.isArray(pv) || pv.length)) data[n.via] = Array.isArray(pv) ? pv[0] : pv;
    const r = await bridge.create(lt.id, data);
    if (!r.ok) {
      setError(r.error);
      return null;
    }
    const parentLabel = parentF ? (links[parentF.to ?? ""] ?? []).find((o) => o.value === data[n!.via])?.label.split(" · ")[0] : undefined;
    setLinkRecs((x) => ({ ...x, [lt.id]: [...(x[lt.id] ?? []), r.value] }));
    setLinks((x) => ({ ...x, [lt.id]: [...(x[lt.id] ?? []), { value: r.value.id, label: parentLabel ? `${label} · ${parentLabel}` : label }] }));
    return r.value.id;
  };

  useEffect(() => {
    let live = true;
    if (request.recordId)
      bridge.get(t.id, request.recordId).then(unwrap).then(
        (r) => live && setValues(r.data),
        (e) => live && setError(e instanceof Error ? e.message : "Couldn’t load"),
      );
    const linked = [...new Set(shown.filter((f) => f.type === "link" && f.to).map((f) => f.to!))];
    for (const to of linked)
      bridge.list({ table: to, limit: 500 }).then(unwrap).then(async (res) => {
        const lt = schema.tables.find((x) => x.id === to);
        // A title that is itself a link (a lease named by its tenant) shows that record's name;
        // a record that belongs to another shows the path ("Biscuit · Lisa Moreau").
        const title = lt?.fields.find((f) => f.id === lt.primaryField);
        const parentF = parentFieldOf(schema.tables, to);
        const nameOf = async (field: Field | undefined) => {
          const names = new Map<string, string>();
          if (!field || field.type !== "link" || !field.to) return names;
          const tt = schema.tables.find((x) => x.id === field.to);
          const want = new Set(res.records.flatMap((r) => (Array.isArray(r.data[field.id]) ? (r.data[field.id] as unknown[]) : [r.data[field.id]])).filter((v): v is string => typeof v === "string"));
          if (want.size) for (const r of unwrap(await bridge.list({ table: field.to, limit: 500 })).records) if (want.has(r.id)) names.set(r.id, labelOf(tt, r));
          return names;
        };
        const [titles, parents] = await Promise.all([nameOf(title), nameOf(parentF as Field | undefined)]);
        if (!live) return;
        const label = (r: SandboxRecord) => {
          const own = title?.type === "link" ? titles.get(String(r.data[title.id])) ?? "Untitled" : labelOf(lt, r);
          const p = parentF ? parents.get(String(r.data[parentF.id])) : undefined;
          return p ? `${own} · ${p}` : own;
        };
        const opts = res.records.map((r) => ({ value: r.id, label: label(r) })).sort((a, b) => a.label.localeCompare(b.label));
        setLinkRecs((x) => ({ ...x, [to]: res.records }));
        setLinks((x) => ({ ...x, [to]: opts }));
      }, () => {});
    return () => {
      live = false;
    };
    // Loads once per opened form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (form: FormData) => {
    setBusy(true);
    setError(null);
    const data: Record<string, unknown> = {};
    for (const f of shown) {
      const raw = form.get(f.id);
      const s = typeof raw === "string" ? raw.trim() : "";
      let v: unknown;
      const several = f.multiple && (f.type === "choice" || f.type === "link");
      if (f.type === "checkbox") v = form.has(f.id);
      else if (several) {
        const list = form.getAll(f.id).map(String).filter(Boolean);
        v = list.length ? list : null;
      } else if (!s) v = null;
      else if (f.type === "hours") v = JSON.parse(s);
      else if (f.type === "file") v = JSON.parse(s);
      else if (f.type === "number" || f.type === "money") v = Number(s);
      else if (f.type === "datetime") v = new Date(s).toISOString();
      else v = s;
      if (v !== null || editing) data[f.id] = v;
    }
    if (!editing) for (const [k, v] of Object.entries(statusDefaults)) if (!(k in data) && t.fields.some((f) => f.id === k)) data[k] = v;
    try {
      if (!editing) return onDone(unwrap(await bridge.create(t.id, data)));
      // The OK comes with the press of "Yes, save" itself: a state set in that click isn't
      // seen by this submit yet, which made the first confirmed save ask again and drop it.
      // A first amount typed into an empty field changes no price: no question for that.
      const changes = amountChanges(t, data, values);
      const confirmed = form.get(CONFIRM_KEY) === "yes" || (changes.length > 0 && onlyFirstAmounts(changes));
      const r = await bridge.update(t.id, request.recordId!, data, confirmed);
      // Amount changes: ask once, in the footer next to Save, then save with the owner's OK.
      if (!r.ok && r.code === "needs_confirmation") {
        setConfirmAmount(changes);
        return setBusy(false);
      }
      onDone(unwrap(r));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t save");
      setBusy(false);
    }
  };

  if (!values) return error ? <p className="text-sm text-red-700">{error}</p> : <p className="text-sm text-muted">Loading…</p>;
  // Asked right under the field being removed, so it is in view.
  const removeAsk = askRemove && (
        <div className="rounded-md border border-line bg-ground px-3 py-2.5 mt-2 text-sm" role="alertdialog" aria-label={`Remove ${askRemove.label}`}>
          {blocked ? (
            <p><b className="font-semibold">{askRemove.label}</b> can’t be removed: {blocked.charAt(0).toLowerCase() + blocked.slice(1)}</p>
          ) : (
            <p>
              Remove <b className="font-semibold">{askRemove.label}</b> from {t.label.toLowerCase()}? It goes from this form, the {singular(t.label).toLowerCase()} page and lists.
              What’s already filled in is kept, so you can bring it back with Undo in Activity.
            </p>
          )}
          <div className="mt-2 flex gap-2">
            {!blocked && <button type="button" className="btn bg-bad text-on-accent hover:opacity-90" disabled={removeBusy} onClick={() => void removeField(askRemove)}>{removeBusy ? "Removing…" : "Remove"}</button>}
            <button type="button" className="btn-ghost" onClick={() => setAskRemove(null)}>{blocked ? "OK" : "Keep it"}</button>
          </div>
        </div>
  );
  return (
    // Two columns on wider screens; long text, photos, opening hours and multi-choices get a full row.
    <form onSubmit={keepTyped(submit)} onChange={() => confirmAmount && setConfirmAmount(null)} className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
      {unitLink && (
        <UnitScan
          table={t.id}
          bridge={bridge}
          customerId={customerLink ? (() => { const v = linkVal(customerLink); return (Array.isArray(v) ? v[0] : v) || undefined; })() : undefined}
          onResult={(r) => {
            // The plate photo goes in the check-in photos either way; the unit is picked when found or added.
            const pf = r.photoField ? shown.find((f) => f.id === r.photoField) : undefined;
            if (pf) {
              const cur = pf.id in filled ? filled[pf.id] : values?.[pf.id];
              setFilled((x) => ({ ...x, [pf.id]: pf.multiple ? [...(Array.isArray(cur) ? cur : cur ? [cur] : []), r.photo] : r.photo }));
            }
            if (!r.ok) return;
            const to = unitLink.to ?? "";
            setLinks((x) => (x[to]?.some((o) => o.value === r.unit.id) ? x : { ...x, [to]: [...(x[to] ?? []), { value: r.unit.id, label: r.unit.label }] }));
            setLink(unitLink, r.unit.id);
          }}
        />
      )}
      {scan && <PlateScan table={t.id} bridge={bridge} onValues={(v) => setFilled((x) => ({ ...x, ...v }))} onFieldsAdded={(fs) => setAdded((x) => [...x, ...fs])} />}
      {shown.map((f) => (
        <div key={f.id} className={fullRow(f) || shown.length < 4 || askRemove?.id === f.id ? "sm:col-span-2" : undefined}>
          {f.type === "checkbox" ? (
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" name={f.id} defaultChecked={values[f.id] === true} className="h-4 w-4 accent-[var(--accent)]" />
                {f.label}
              </label>
              {removing && (
                <button type="button" className="rounded p-0.5 text-faint hover:bg-ink/[0.06] hover:text-bad" aria-label={`Remove ${f.label}`} title={`Remove “${f.label}”`} onClick={() => setAskRemove(f)}>
                  <Scissors className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2">
                <label className="label" htmlFor={`rf-${f.id}`}>
                  {f.label}
                  {f.required && <span className="text-accent"> *</span>}
                </label>
                {removing && f.id !== t.primaryField && (
                  <button type="button" className="-mt-0.5 rounded p-0.5 text-faint hover:bg-ink/[0.06] hover:text-bad" aria-label={`Remove ${f.label}`} title={`Remove “${f.label}”`} onClick={() => setAskRemove(f)}>
                    <Scissors className="h-3.5 w-3.5" />
                  </button>
                )}
                {!removing && canSwitch(f) && (
                  <button
                    type="button"
                    className="-mt-0.5 rounded px-1 text-xs font-medium text-muted hover:bg-ink/[0.06] hover:text-ink"
                    disabled={multiBusy === f.id}
                    title={f.multiple ? `Allow only one ${f.label.toLowerCase()} per ${singular(t.label).toLowerCase()}` : `Pick more than one ${f.label.toLowerCase()} for the same ${singular(t.label).toLowerCase()}`}
                    onClick={() => (f.multiple ? setAskOne(f.id) : void setSeveral(f, true))}
                  >
                    {multiBusy === f.id ? "Saving…" : f.multiple ? "Only one" : "Pick several"}
                  </button>
                )}
              </div>
              {askOne === f.id && (
                <div className="mb-2 rounded-md border border-line bg-ground px-3 py-2 text-sm" role="alertdialog" aria-label={`Only one ${f.label}`}>
                  <p>
                    Allow only one <b className="font-semibold">{f.label.toLowerCase()}</b> per {singular(t.label).toLowerCase()}? Where more than one is picked now, it&rsquo;s cleared. Undo in Activity brings it back.
                  </p>
                  <div className="mt-2 flex gap-2">
                    <button type="button" className="btn-primary px-3 py-1.5 text-sm" disabled={multiBusy === f.id} onClick={() => void setSeveral(f, false)}>Only one</button>
                    <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setAskOne(null)}>Keep several</button>
                  </div>
                </div>
              )}
              {f.type === "link" ? (
                <Select
                  id={`rf-${f.id}`}
                  name={f.id}
                  required={f.required}
                  multiple={f.multiple}
                  value={linkVal(f)}
                  onChange={(v) => setLink(f, v)}
                  placeholder={f.required ? "Choose…" : "—"}
                  options={[...(!f.multiple && !f.required && linkVal(f) ? [{ value: "", label: "—" }] : []), ...optionsFor(f)]}
                  onAdd={addLinked(f)}
                  addLabel={singular(schema.tables.find((x) => x.id === f.to)?.label ?? f.label).toLowerCase()}
                  searchable
                />
              ) : (
                <FieldInput key={`${f.id}:${f.multiple ? "many" : "one"}:${JSON.stringify(filled[f.id] ?? null)}`} field={f} value={f.id in filled ? filled[f.id] : values[f.id]} table={t.id} bridge={bridge} options={(f.options ?? []).map((o) => ({ value: o.id, label: o.label }))} />
              )}
            </>
          )}
          {askRemove?.id === f.id && removeAsk}
        </div>
      ))}
      <div className="flex flex-wrap items-start gap-x-5 gap-y-2 sm:col-span-2">
        <AddField table={t.id} onAdded={(f) => setAdded((x) => [...x, f])} />
        {edit?.canChangeSetup && shown.some((f) => f.id !== t.primaryField) && (
          <button type="button" className="inline-flex items-center gap-1 text-sm font-medium text-muted hover:text-ink hover:underline" onClick={() => { setRemoving((r) => !r); setAskRemove(null); }}>
            {removing ? <><Check className="h-4 w-4" /> Done removing</> : <><Scissors className="h-4 w-4" /> Remove fields</>}
          </button>
        )}
      </div>
      {/* Always in view at the bottom of the dialog, however long the form: the buttons, and every
          error or question a save or delete raises. Below the fields they were scrolled out of
          sight, so a save that stopped to ask looked like a Save button that did nothing. */}
      <div className="sticky -bottom-4 -mx-5 -mb-4 border-t border-line bg-card px-5 py-3 sm:col-span-2">
        {error && <p role="alert" className="mb-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {confirmAmount && (
          <p role="alert" className="mb-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {amountText(t, confirmAmount, schema.business.currency)} Save it?
          </p>
        )}
        {deleting === "asking" && (
          <p role="alert" className="mb-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
            Delete this {singular(t.label).toLowerCase()}? It’s kept in the activity log.
          </p>
        )}
        <div className="flex items-center justify-end gap-2">
          {deleting === "asking" ? (
            <>
              <button type="button" className="btn-ghost" onClick={() => setDeleting("no")}>Keep it</button>
              <button type="button" className="btn bg-bad text-on-accent hover:opacity-90" onClick={() => void remove()}>Yes, delete</button>
            </>
          ) : (
            <>
              {editing && (
                <button type="button" className="mr-auto text-sm font-medium text-red-700 hover:underline" disabled={deleting === "busy"} onClick={() => setDeleting("asking")}>
                  {deleting === "busy" ? "Deleting…" : "Delete"}
                </button>
              )}
              <button type="button" className="btn-ghost" onClick={() => (confirmAmount ? setConfirmAmount(null) : onDone(null))}>{confirmAmount ? "Not yet" : "Cancel"}</button>
              {confirmAmount ? (
                <button className="btn-primary" name={CONFIRM_KEY} value="yes" disabled={busy}>{busy ? "Saving…" : "Yes, save"}</button>
              ) : (
                <button className="btn-primary" disabled={busy}>{busy ? "Saving…" : (request.submitLabel ?? (editing ? "Save" : "Add"))}</button>
              )}
            </>
          )}
        </div>
      </div>
    </form>
  );
}

/** "Purchase price changes from $850,000.00 to $890,000.00." — what the owner is asked to OK. */
export function amountText(t: { fields: { id: string; label: string }[] }, changes: { field: string; from: number | null; to: number | null }[], currency: string): string {
  if (!changes.length) return "This changes an amount.";
  return changes
    .map((c) => {
      const label = t.fields.find((f) => f.id === c.field)?.label ?? "An amount";
      if (c.to === null) return `${label} gets cleared (was ${formatMoney(c.from ?? 0, currency)}).`;
      if (c.from === null) return `${label} is set to ${formatMoney(c.to, currency)}.`;
      return `${label} changes from ${formatMoney(c.from, currency)} to ${formatMoney(c.to, currency)}.`;
    })
    .join(" ");
}

/** Fields that need the form's full width. */
const fullRow = (f: Field) => f.type === "long_text" || f.type === "file" || f.type === "hours" || (f.multiple && (f.type === "choice" || f.type === "link"));

function FieldInput({ field: f, value, options, table, bridge }: { field: Field; value: unknown; options: { value: string; label: string }[]; table: string; bridge: SandboxBridge }) {
  const id = `rf-${f.id}`;
  const str = value == null ? "" : String(value);
  const common = { id, name: f.id, required: f.required, className: "input", defaultValue: str };
  switch (f.type) {
    case "long_text":
      return <textarea {...common} rows={3} />;
    case "number":
      return <input {...common} type="number" step="any" inputMode="decimal" />;
    case "money":
      return <input {...common} type="number" step="0.01" inputMode="decimal" />;
    case "date":
      return <DatePicker id={id} name={f.id} required={f.required} defaultValue={str.slice(0, 10)} />;
    case "datetime":
      return <DatePicker id={id} name={f.id} required={f.required} withTime defaultValue={str ? toLocal(str) : ""} />;
    case "file":
      return <FileField id={id} name={f.id} required={f.required} initial={value} table={table} field={f.id} label={f.label} multiple={f.multiple} bridge={bridge} />;
    case "email":
      return <input {...common} type="email" autoComplete="off" />;
    case "phone":
      return <input {...common} type="tel" autoComplete="off" />;
    case "status":
    case "choice":
    case "link":
      return <ChoiceInput id={id} name={f.id} required={f.required} initial={value} options={options} table={table} field={f} multiple={f.multiple} />;
    case "hours":
      return <HoursInput name={f.id} initial={value} />;
    default:
      return <input {...common} type="text" />;
  }
}

/** Photos, videos or files for a file field: uploaded as they're picked, saved with the form. */
function FileField({ id, name, required, initial, table, field, label, multiple, bridge }: { id: string; name: string; required?: boolean; initial: unknown; table: string; field: string; label: string; multiple?: boolean; bridge: SandboxBridge }) {
  const [value, setValue] = useState<unknown>(initial);
  const media = multiple || /photo|picture|image|logo|cover|receipt|video|gallery|before|after/i.test(label);
  return <MediaUploader id={id} name={name} required={required} bridge={bridge} table={table} field={field} value={value} onChange={setValue} multiple={multiple} accept={media ? "image/*,video/*" : "*/*"} />;
}
