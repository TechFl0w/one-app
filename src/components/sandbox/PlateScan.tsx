"use client";

import { useRef, useState } from "react";
import { AlertTriangle, Camera, Check, Loader2 } from "lucide-react";
import { isHeicFile, toWebImage } from "@/lib/heic";
import type { CheckInPlateResult, SandboxBridge } from "@/sandbox/protocol";
import { useSandbox } from "./SandboxProvider";
import { recordPath } from "@/engine/recordPage";
import { useEditOptional } from "@/components/edit/editContext";
import { newId } from "@/engine/editing";
import type { Field as BpField } from "@/schema/blueprint";

type Missing = { key: string; label: string; value: string };
export type AddedField = { id: string; label: string; type: string };

/**
 * "Scan VIN or serial plate" at the top of a unit's form: the owner snaps the plate (or picks a
 * photo), the photo is shrunk in the browser, and what the plate says lands in the form's fields to
 * check before saving. Shown on any table with a VIN / serial field (engine/plateScan).
 */

const MAX_EDGE = 1600;

/** A photo as a JPEG under ~1 MB, base64, oriented the way it was taken. */
async function plateImage(picked: File): Promise<{ data: string; mime: string }> {
  const file = isHeicFile({ type: picked.type, name: picked.name }) ? await toWebImage(picked) : picked;
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn’t read that photo."))), "image/jpeg", 0.88));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { data: btoa(bin), mime: "image/jpeg" };
}

export function PlateScan({ table, bridge, onValues, onFieldsAdded }: { table: string; bridge: SandboxBridge; onValues: (values: Record<string, string | number>) => void; onFieldsAdded?: (fields: AddedField[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const edit = useEditOptional();
  /**
   * Details the lookup found that this list has no field for (engine, GVWR, drive…): add the
   * fields to the list (one setup change, undoable) and fill them, so nothing found is dropped.
   * Someone who can't change the setup sees them in the summary instead.
   */
  const addMissing = async (missing: Missing[]): Promise<{ values: Record<string, string>; added: string[]; left: Missing[] }> => {
    const t = edit?.blueprint.tables.find((x) => x.id === table);
    if (!edit || !t || !edit.canChangeSetup || !missing.length) return { values: {}, added: [], left: missing };
    const taken = new Set(edit.blueprint.tables.flatMap((x) => x.fields.map((f) => f.id)));
    const fresh = missing
      .filter((m) => !t.fields.some((f) => f.label.toLowerCase() === m.label.toLowerCase()))
      .map((m) => {
        const id = newId("fld", m.label, taken);
        taken.add(id);
        return { m, field: { id, label: m.label, type: "text" } as BpField };
      });
    if (!fresh.length) return { values: {}, added: [], left: missing };
    const err = await edit.applyNow(
      fresh.map(({ field }) => ({ op: "addField" as const, tableId: table, field })),
      `Add ${fresh.map(({ m }) => m.label).join(", ")} to ${t.label} for VIN scans`,
    );
    if (err) return { values: {}, added: [], left: missing };
    onFieldsAdded?.(fresh.map(({ field }) => ({ id: field.id, label: field.label, type: "text" })));
    return { values: Object.fromEntries(fresh.map(({ m, field }) => [field.id, m.value])), added: fresh.map(({ m }) => m.label), left: missing.filter((m) => !fresh.some((f) => f.m === m)) };
  };
  const sandbox = useSandbox();
  const [state, setState] = useState<{ kind: "idle" } | { kind: "busy" } | { kind: "done"; summary: string; warning?: string; existing?: { id: string; label: string } } | { kind: "error"; message: string }>({ kind: "idle" });
  const pick = async (file: File | undefined) => {
    if (!file || !bridge.readPlate) return;
    setState({ kind: "busy" });
    try {
      const image = await plateImage(file);
      const r = await bridge.readPlate(table, image);
      if (!r.ok) return setState({ kind: "error", message: r.error });
      const extra = await addMissing(r.value.missing ?? []);
      onValues({ ...r.value.values, ...extra.values });
      const notes = [
        extra.added.length ? `Added ${extra.added.join(", ")} to this list so they fill in too.` : "",
        extra.left.length ? `Also found: ${extra.left.map((m) => `${m.label} ${m.value}`).join("; ")}.` : "",
      ].filter(Boolean);
      setState({ kind: "done", summary: [r.value.summary, ...notes].join(" "), ...(r.value.warning ? { warning: r.value.warning } : {}), ...(r.value.existing ? { existing: r.value.existing } : {}) });
    } catch (e) {
      setState({ kind: "error", message: e instanceof Error ? e.message : "Couldn’t read the plate. Try again." });
    } finally {
      if (input.current) input.current.value = "";
    }
  };
  const busy = state.kind === "busy";
  return (
    <div className="rounded-md border border-line bg-ground px-3 py-2.5 sm:col-span-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          type="button"
          className="btn-ghost inline-flex items-center gap-1.5 border border-line px-3 py-1.5 text-sm transition-colors hover:border-[color-mix(in_srgb,var(--color-ink)_25%,var(--color-line))]"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
          {busy ? "Reading the plate…" : state.kind === "done" ? "Scan again" : "Scan VIN or serial plate"}
        </button>
        {state.kind === "idle" && <span className="text-xs text-muted">Snap the plate or door sticker and the details fill in.</span>}
      </div>
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" aria-label="Photo of the VIN or serial plate" onChange={(e) => void pick(e.target.files?.[0])} />
      {state.kind === "done" && (
        <p className="mt-2 flex items-start gap-1.5 text-sm" role="status">
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
          {state.summary}
        </p>
      )}
      {state.kind === "done" && state.existing && (
        <p className="mt-1.5 flex flex-wrap items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-sm text-amber-900" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          You already have this one: {state.existing.label}.
          {sandbox && (
            <a className="font-medium underline" href={recordPath(sandbox.basePath, table, state.existing.id)}>
              Open it
            </a>
          )}
        </p>
      )}
      {state.kind === "done" && state.warning && (
        <p className="mt-1.5 flex items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-sm text-amber-900" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {state.warning}
        </p>
      )}
      {state.kind === "error" && <p className="mt-2 rounded-md bg-red-50 px-2 py-1.5 text-sm text-red-700" role="alert">{state.message}</p>}
    </div>
  );
}

/**
 * "Scan VIN or serial plate" on a job form (checking a unit in): the photo is saved as a check-in
 * photo and read; the unit with that VIN or serial is picked on the form, or added under the customer
 * already picked when it's new (engine/checkIn).
 */
export function UnitScan({ table, bridge, customerId, onResult }: { table: string; bridge: SandboxBridge; customerId?: string; onResult: (r: CheckInPlateResult) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ kind: "idle" } | { kind: "busy" } | { kind: "done"; text: string; warning?: string } | { kind: "error"; message: string }>({ kind: "idle" });
  const pick = async (file: File | undefined) => {
    if (!file || !bridge.checkInPlate) return;
    setState({ kind: "busy" });
    try {
      const r = await bridge.checkInPlate(table, await plateImage(file), customerId);
      if (!r.ok) return setState({ kind: "error", message: r.error });
      onResult(r.value);
      const v = r.value;
      if (!v.ok) return setState({ kind: "error", message: v.needs === "customer" ? `${v.read ? `${v.read.summary} ` : ""}It isn’t in your units yet: pick the customer above, then scan again and it gets added.` : v.message });
      const what = v.unit.status === "added" ? `Added ${v.unit.label} to your units and picked it.` : `Picked ${v.unit.label}, already in your units.`;
      setState({ kind: "done", text: `${what} The photo is in the check-in photos.`, ...(v.read?.warning ? { warning: v.read.warning } : {}) });
    } catch (e) {
      setState({ kind: "error", message: e instanceof Error ? e.message : "Couldn’t read the plate. Try again." });
    } finally {
      if (input.current) input.current.value = "";
    }
  };
  const busy = state.kind === "busy";
  return (
    <div className="rounded-md border border-line bg-ground px-3 py-2.5 sm:col-span-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" className="btn-ghost inline-flex items-center gap-1.5 border border-line px-3 py-1.5 text-sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
          {busy ? "Reading the plate…" : state.kind === "done" ? "Scan again" : "Scan VIN or serial plate"}
        </button>
        {state.kind === "idle" && <span className="text-xs text-muted">Snap the plate: the unit is found, or added if it’s new.</span>}
      </div>
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" aria-label="Photo of the VIN or serial plate" onChange={(e) => void pick(e.target.files?.[0])} />
      {state.kind === "done" && (
        <p className="mt-2 flex items-start gap-1.5 text-sm" role="status">
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
          {state.text}
        </p>
      )}
      {state.kind === "done" && state.warning && <p className="mt-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-sm text-amber-900" role="alert">{state.warning}</p>}
      {state.kind === "error" && <p className="mt-2 rounded-md bg-red-50 px-2 py-1.5 text-sm text-red-700" role="alert">{state.message}</p>}
    </div>
  );
}
