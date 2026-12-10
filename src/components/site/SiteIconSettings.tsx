"use client";

import { useState } from "react";
import { toWebImage } from "@/lib/heic";

type Img = { path: string; name: string };
type Res = { ok?: boolean; message?: string };

/** A square 256px PNG from any photo (centre crop), so the tab icon is small and sharp. */
async function squareIcon(file: File): Promise<File> {
  const src = await toWebImage(file);
  const bitmap = await createImageBitmap(src, { imageOrientation: "from-image" });
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  canvas.getContext("2d")!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256);
  bitmap.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
  if (!blob) throw new Error("Couldn’t read that picture.");
  return new File([blob], "icon.png", { type: "image/png" });
}

/**
 * Website › Details: the icon in the browser tab (website, landing pages, booking page). Without
 * one, the logo is used, else the business's first letter on its colour.
 */
export function SiteIconSettings({ icon, preview, hasLogo, upload, save }: { icon: Img | undefined; preview: string; hasLogo: boolean; upload: (name: string, size: number, mime: string) => Promise<{ path: string; url: string } | { error: string }>; save: (icon: Img | null) => Promise<Res> }) {
  const [src, setSrc] = useState(preview);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Res | null>(null);
  const pick = async (picked: File | undefined) => {
    if (!picked) return;
    setBusy(true);
    setRes(null);
    try {
      const f = await squareIcon(picked);
      const t = await upload(f.name, f.size, f.type);
      if ("error" in t) throw new Error(t.error);
      const r = await fetch(t.url, { method: "PUT", body: f, headers: { "content-type": f.type } }).catch(() => null);
      if (!r?.ok) throw new Error("Couldn’t upload the icon.");
      const out = await save({ path: t.path, name: picked.name.slice(0, 255) });
      setRes(out);
      if (out.ok) setSrc(URL.createObjectURL(f));
    } catch (e) {
      setRes({ message: e instanceof Error ? e.message : "Couldn’t save the icon." });
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    const out = await save(null);
    setRes(out);
    if (out.ok) setSrc(`${preview.split("?")[0]}?r=${Date.now()}`);
    setBusy(false);
  };
  return (
    <section className="card max-w-2xl">
      <div className="border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold">Browser tab icon</h2>
        <p className="mt-0.5 text-[13px] text-muted">Shown in the browser tab and bookmarks for your website, landing pages and booking page. {icon ? "" : hasLogo ? "Until you add one, your logo is used." : "Until you add one, your first letter is used."}</p>
      </div>
      <div className="flex flex-wrap items-center gap-4 p-5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="Current icon" width={48} height={48} className="h-12 w-12 rounded-md border border-line bg-card object-cover" />
        <label className={`btn-ghost cursor-pointer ${busy ? "pointer-events-none opacity-60" : ""}`}>
          {busy ? "Saving…" : icon ? "Change icon" : "Upload icon"}
          <input type="file" accept="image/*,.heic,.heif" className="sr-only" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {icon && <button type="button" className="btn-ghost" disabled={busy} onClick={() => void remove()}>Remove</button>}
        <p className="w-full text-[12px] text-faint">A square picture works best; we crop it to a square.</p>
        {res?.message && <p role={res.ok ? "status" : "alert"} className={`w-full rounded-md px-3 py-2 text-sm ${res.ok ? "bg-accent-tint text-accent" : "bg-bad/10 text-bad"}`}>{res.message}</p>}
      </div>
    </section>
  );
}
