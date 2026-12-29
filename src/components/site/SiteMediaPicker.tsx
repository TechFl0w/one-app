"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ImagePlus, Search, Shapes, Upload, X } from "lucide-react";
import { DynamicIcon, iconNames, type IconName } from "lucide-react/dynamic";
import { toWebImage } from "@/lib/heic";
import { iconMatches } from "@/engine/siteIconSearch";
import { isStockPath } from "@/engine/siteStock";

type Img = { path: string; name: string };
export type UploadTarget = (name: string, size: number, mime: string) => Promise<{ path: string; url: string } | { error: string }>;

/**
 * The photo and icon picker on the page editor: an icon from the icon library (searched by what
 * it shows: "garden" finds leaves and shovels), a photo already on the website, or a new photo
 * (iPhone photos too). A bottom sheet on a phone.
 */
export function SiteMediaPicker({ title, icons, many, hint, current, used, upload, onIcon, onPhotos, onClear, onClose }: {
  title: string;
  /** Icons can be picked (cards); otherwise only photos. */
  icons: boolean;
  /** Several photos at once (a gallery). */
  many?: boolean;
  /** The card's words: the first icons shown fit them. */
  hint?: string;
  current?: { icon?: string; image?: string };
  /** Photos already on the website (path, name and a URL to show). */
  used: (Img & { url: string })[];
  upload: UploadTarget;
  onIcon: (name: string) => void;
  onPhotos: (imgs: (Img & { url: string })[]) => void;
  /** "No image": back to the automatic icon (cards) or no photo. */
  onClear?: () => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"icon" | "photo">(icons && !current?.image ? "icon" : "photo");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => {
    if (tab === "icon") search.current?.focus();
  }, [tab]);
  const found = useMemo(() => iconMatches(iconNames as readonly string[], q, hint, 60), [q, hint]);

  const send = async (picked: FileList | null) => {
    if (!picked?.length) return;
    setBusy(true);
    setErr(null);
    const out: (Img & { url: string })[] = [];
    for (const raw of [...picked].slice(0, many ? 12 : 1)) {
      const f = await toWebImage(raw).catch((e: Error) => { setErr(e.message); return null; });
      if (!f) continue;
      const t = await upload(f.name, f.size, f.type);
      if ("error" in t) { setErr(t.error); continue; }
      const r = await fetch(t.url, { method: "PUT", body: f, headers: { "content-type": f.type } }).catch(() => null);
      if (!r?.ok) { setErr("Couldn’t upload the photo. Try again."); continue; }
      out.push({ path: t.path, name: f.name, url: URL.createObjectURL(f) });
    }
    setBusy(false);
    if (out.length) onPhotos(out);
  };

  const tabCls = (on: boolean) => `inline-flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-[14px] font-semibold ${on ? "bg-white text-[#141414] shadow-[0_0_0_1px_#cfd6d9]" : "text-[#5b6468] hover:text-[#141414]"}`;
  return (
    <div data-comment-ui className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 sm:items-center sm:p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white text-[#141414] shadow-[0_24px_64px_rgb(0_0_0/0.3)] sm:max-w-[640px] sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-[#e3e8ea] px-5 py-3.5">
          <p className="min-w-0 flex-1 truncate text-[16px] font-semibold">{title}</p>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-[#5b6468] hover:bg-[#eef4f5] hover:text-[#141414]" aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        {icons && (
          <div className="px-5 pt-4">
            <div role="tablist" className="flex gap-1 rounded-lg bg-[#eef1f2] p-1">
              <button type="button" role="tab" aria-selected={tab === "icon"} className={tabCls(tab === "icon")} onClick={() => setTab("icon")}><Shapes className="h-4 w-4" /> Icon</button>
              <button type="button" role="tab" aria-selected={tab === "photo"} className={tabCls(tab === "photo")} onClick={() => setTab("photo")}><ImagePlus className="h-4 w-4" /> Photo</button>
            </div>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {tab === "icon" ? (
            <>
              <label className="flex items-center gap-2 rounded-lg border border-[#cfd6d9] px-3 focus-within:border-[#0f6f7c]">
                <Search aria-hidden className="h-4 w-4 text-[#5b6468]" />
                <input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search icons: garden, phone, scissors…" className="h-11 min-w-0 flex-1 bg-transparent text-[15px] outline-none" aria-label="Search the icon library" />
              </label>
              <p className="mt-2 text-[12px] text-[#5b6468]">{q.trim() ? `${found.length === 60 ? "60+" : found.length} icons` : "Icons that fit this card. Search for more: there are over 1,500."}</p>
              {found.length ? (
                <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {found.map((n) => (
                    <button key={n} type="button" onClick={() => onIcon(n)} title={n.replace(/-/g, " ")} aria-label={`Icon: ${n.replace(/-/g, " ")}`} aria-pressed={current?.icon === n} className={`flex aspect-square flex-col items-center justify-center gap-1.5 rounded-lg border p-1.5 text-[#0f6f7c] hover:border-[#0f6f7c] hover:bg-[#eef4f5] ${current?.icon === n ? "border-[#0f6f7c] bg-[#eef4f5]" : "border-[#e3e8ea]"}`}>
                      <DynamicIcon name={n as IconName} className="h-6 w-6" strokeWidth={1.75} fallback={() => <span className="h-6 w-6" />} />
                      <span className="w-full truncate text-center text-[10px] text-[#5b6468]">{n.replace(/-/g, " ")}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mt-6 text-center text-[14px] text-[#5b6468]">No icon for “{q}”. Try another word, like “tools” or “heart”.</p>
              )}
            </>
          ) : (
            <>
              <input ref={file} type="file" accept="image/*,.heic,.heif" multiple={many} className="hidden" onChange={(e) => { void send(e.target.files); e.target.value = ""; }} />
              <button type="button" disabled={busy} onClick={() => file.current?.click()} className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#cfd6d9] px-4 py-8 text-[15px] font-semibold text-[#0f6f7c] hover:border-[#0f6f7c] hover:bg-[#f4f9fa] disabled:opacity-60">
                <Upload className="h-6 w-6" />
                {busy ? "Uploading…" : many ? "Upload photos" : "Upload a photo"}
                <span className="text-[12px] font-normal text-[#5b6468]">From your phone or computer. iPhone photos work too.</span>
              </button>
              {err && <p role="alert" className="mt-2 text-[13px] text-[#b42318]">{err}</p>}
              {used.length > 0 && (
                <>
                  <p className="mt-5 text-[13px] font-semibold text-[#5b6468]">Photos already on your website</p>
                  <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {used.map((p) => (
                      <button key={p.path} type="button" onClick={() => onPhotos([p])} aria-label={`Use ${p.name}${isStockPath(p.path) ? " (stock photo)" : ""}`} className={`relative overflow-hidden rounded-lg border-2 ${current?.image === p.path ? "border-[#0f6f7c]" : "border-transparent hover:border-[#0f6f7c]/60"}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL or a local preview */}
                        <img src={p.url} alt="" className="aspect-square w-full object-cover" />
                        {isStockPath(p.path) && <span aria-hidden className="absolute bottom-1 left-1 rounded-full bg-[#1d2427]/85 px-2 py-0.5 text-[11px] font-medium text-white">Stock</span>}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </div>
        {onClear && (current?.icon || current?.image) && (
          <div className="border-t border-[#e3e8ea] px-5 py-3">
            <button type="button" onClick={onClear} className="text-[14px] font-medium text-[#5b6468] hover:text-[#141414]">{icons ? "No picture of my own (pick an icon from the words)" : "No photo"}</button>
          </div>
        )}
      </div>
    </div>
  );
}
