"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ImagePlus, Plus, Trash2, Upload } from "lucide-react";
import { toWebImage } from "@/lib/heic";
import type { UploadTarget } from "./SiteMediaPicker";

export type SiteImage = { path: string; name: string; url?: string; from: "site" | "chat" | "files" | "table"; table?: string; used: boolean };

const FROM: Record<SiteImage["from"], string> = { site: "Website photo", chat: "Sent in the chat", files: "Uploaded by an AI app", table: "In your records" };

/**
 * Website › Images: the website's own photos (upload more, take out ones no page uses) and every
 * other picture the business has in Tailor Waves (sent in the chat, uploaded by an AI app, in a
 * record), each one tap from being a website photo. Pages pick from the website's photos.
 */
export function SiteImages({ images, upload, add, remove }: {
  images: SiteImage[];
  upload: UploadTarget;
  add: (paths: string[]) => Promise<{ added: number; message?: string }>;
  remove: (path: string) => Promise<{ ok: boolean; message?: string }>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const input = useRef<HTMLInputElement>(null);
  const site = images.filter((i) => i.from === "site");
  const other = images.filter((i) => i.from !== "site");
  const notYet = other.filter((i) => !added.has(i.path));

  const send = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy("upload");
    setNote(null);
    let ok = 0;
    for (const raw of Array.from(files).slice(0, 24)) {
      const f = await toWebImage(raw).catch((e: Error) => { setNote({ text: e.message, bad: true }); return null; });
      if (!f) continue;
      const t = await upload(f.name, f.size, f.type);
      if ("error" in t) { setNote({ text: t.error, bad: true }); continue; }
      const r = await fetch(t.url, { method: "PUT", body: f, headers: { "content-type": f.type } }).catch(() => null);
      if (r?.ok) ok++;
      else setNote({ text: "Couldn’t upload a photo. Try again.", bad: true });
    }
    setBusy(null);
    if (input.current) input.current.value = "";
    if (ok) {
      setNote({ text: ok === 1 ? "Photo added to your website photos." : `${ok} photos added to your website photos.` });
      start(() => router.refresh());
    }
  };
  const addSome = async (paths: string[]) => {
    setBusy(paths.length === 1 ? paths[0] : "all");
    setNote(null);
    const r = await add(paths);
    setBusy(null);
    if (r.added) {
      setAdded((s) => new Set([...s, ...paths]));
      start(() => router.refresh());
    }
    setNote(r.message ? { text: r.message, bad: true } : { text: r.added === 1 ? "Added to your website photos." : `${r.added} photos added to your website photos.` });
  };
  const take = async (path: string) => {
    if (!window.confirm("Take this photo out of your website photos? It’s deleted from Tailor Waves.")) return;
    setBusy(path);
    setNote(null);
    const r = await remove(path);
    setBusy(null);
    if (r.ok) start(() => router.refresh());
    else setNote({ text: r.message ?? "Couldn’t remove the photo.", bad: true });
  };

  const tile = (i: SiteImage, foot: React.ReactNode) => (
    <li key={i.path} className="overflow-hidden rounded-lg border border-line bg-card">
      {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL */}
      {i.url ? <img src={i.url} alt={i.name} loading="lazy" className="aspect-[4/3] w-full bg-ink/[0.04] object-cover" /> : <div className="flex aspect-[4/3] items-center justify-center bg-ink/[0.04] p-2 text-center text-xs text-muted">{i.name}</div>}
      <div className="flex min-h-11 items-center gap-2 px-2.5 py-2 text-[13px]">{foot}</div>
    </li>
  );

  return (
    <div className="max-w-5xl space-y-8">
      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Website photos</h2>
            <p className="mt-0.5 text-sm text-muted">Every page of your website picks its photos from here.</p>
          </div>
          <input ref={input} type="file" accept="image/*,.heic,.heif" multiple hidden onChange={(e) => void send(e.target.files)} />
          <button type="button" className="btn-primary px-3 py-1.5 text-sm" disabled={busy === "upload"} onClick={() => input.current?.click()}>
            <Upload className="h-4 w-4" /> {busy === "upload" ? "Uploading…" : "Upload photos"}
          </button>
        </div>
        {note && <p role={note.bad ? "alert" : "status"} className={`mt-3 text-sm ${note.bad ? "text-[#b42318]" : "text-muted"}`}>{note.text}</p>}
        {site.length ? (
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {site.map((i) =>
              tile(
                i,
                i.used ? (
                  <span className="inline-flex items-center gap-1 text-muted"><Check className="h-3.5 w-3.5" /> On your website</span>
                ) : (
                  <>
                    <span className="text-muted">Not on a page yet</span>
                    <button type="button" className="ml-auto rounded-md p-1.5 text-muted hover:bg-ink/[0.05] hover:text-ink disabled:opacity-50" disabled={busy === i.path} onClick={() => void take(i.path)} aria-label={`Take ${i.name} out of your website photos`}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                ),
              ),
            )}
          </ul>
        ) : (
          <p className="mt-4 rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">No photos of your own yet. Upload some, or add the ones you already have in Tailor Waves below.</p>
        )}
      </section>

      {other.length > 0 && (
        <section>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">Your other photos in Tailor Waves</h2>
              <p className="mt-0.5 text-sm text-muted">Photos you sent in the chat, that an AI app uploaded, or that are in your records. Add any of them to your website photos; the originals stay where they are.</p>
            </div>
            {notYet.length > 1 && (
              <button type="button" className="btn-ghost px-3 py-1.5 text-sm" disabled={busy === "all" || pending} onClick={() => void addSome(notYet.map((i) => i.path))}>
                <Plus className="h-4 w-4" /> {busy === "all" ? "Adding…" : `Add all ${notYet.length}`}
              </button>
            )}
          </div>
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {other.map((i) =>
              tile(
                i,
                <>
                  <span className="min-w-0 truncate text-muted" title={i.from === "table" ? `In ${i.table}` : FROM[i.from]}>{i.from === "table" ? `In ${i.table}` : FROM[i.from]}</span>
                  {added.has(i.path) ? (
                    <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-muted"><Check className="h-3.5 w-3.5" /> Added</span>
                  ) : (
                    <button type="button" className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 font-medium text-accent hover:bg-accent-tint disabled:opacity-50" disabled={busy === i.path || busy === "all"} onClick={() => void addSome([i.path])}>
                      <ImagePlus className="h-3.5 w-3.5" /> {busy === i.path ? "Adding…" : "Use on website"}
                    </button>
                  )}
                </>,
              ),
            )}
          </ul>
        </section>
      )}
    </div>
  );
}
