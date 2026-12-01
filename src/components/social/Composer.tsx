"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Plus, Video, X } from "lucide-react";
import { Dialog } from "@/components/edit/Dialog";
import { postProblems } from "@/integrations/social/limits";
import type { PostLimits, SocialProvider } from "@/integrations/social/types";
import type { NewPost, SocialPost } from "@/server/social";
import { NETWORKS, NetworkMark } from "./networks";

export interface ComposerAccount {
  id: string;
  provider: SocialProvider;
  name: string;
  pictureUrl: string | null;
  ok: boolean;
  limits: PostLimits;
}

type Upload = { key: string; name: string; mime: string; preview: string; path?: string; error?: string };

/**
 * "+ New post": one post to any connected accounts, now or later. Each network's rules (length,
 * photo needed, video allowed) are checked as the owner types, per account.
 */
export function Composer(props: {
  accounts: ComposerAccount[];
  bookingUrl: string | null;
  upload: (name: string, size: number, mime: string) => Promise<{ path: string; url: string } | { error: string }>;
  create: (p: NewPost) => Promise<{ ok: boolean; post?: SocialPost; problems?: string[] }>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const usable = props.accounts.filter((a) => a.ok);
  const [picked, setPicked] = useState<string[]>(usable.map((a) => a.id));
  const [text, setText] = useState("");
  const [link, setLink] = useState("");
  const [files, setFiles] = useState<Upload[]>([]);
  const [later, setLater] = useState(false);
  const [when, setWhen] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [done, setDone] = useState<SocialPost | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  const media = files.filter((f) => f.path).map((f) => ({ path: f.path!, mime: f.mime, name: f.name }));
  const uploading = files.some((f) => !f.path && !f.error);
  const perAccount = useMemo(
    () => usable.filter((a) => picked.includes(a.id)).map((a) => ({ a, problems: postProblems(a.limits, NETWORKS[a.provider].short, { text, link: link || null, media }) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [picked, text, link, files, props.accounts],
  );
  const blocked = !picked.length || uploading || perAccount.some((x) => x.problems.length) || (later && !when);
  const tightest = Math.min(...perAccount.map((x) => x.a.limits.maxChars), Infinity);

  function reset() {
    setText("");
    setLink("");
    setFiles([]);
    setLater(false);
    setWhen("");
    setErrors([]);
    setDone(null);
    setPicked(usable.map((a) => a.id));
  }

  async function add(list: FileList | null) {
    for (const f of Array.from(list ?? [])) {
      const key = crypto.randomUUID();
      const u: Upload = { key, name: f.name, mime: f.type || "application/octet-stream", preview: URL.createObjectURL(f) };
      setFiles((xs) => [...xs, u]);
      const t = await props.upload(f.name, f.size, u.mime);
      if ("error" in t) {
        setFiles((xs) => xs.map((x) => (x.key === key ? { ...x, error: t.error } : x)));
        continue;
      }
      const r = await fetch(t.url, { method: "PUT", body: f, headers: { "content-type": u.mime } }).catch(() => null);
      setFiles((xs) => xs.map((x) => (x.key === key ? (r?.ok ? { ...x, path: t.path } : { ...x, error: "Upload failed" }) : x)));
    }
  }

  function submit() {
    setErrors([]);
    start(async () => {
      const r = await props.create({ text, link: link || null, media, accountIds: picked, scheduledAt: later && when ? new Date(when).toISOString() : null });
      if (!r.ok) return setErrors(r.problems ?? ["It didn’t go"]);
      setDone(r.post ?? null);
      router.refresh();
    });
  }

  const name = (id: string) => props.accounts.find((a) => a.id === id);
  return (
    <>
      <button type="button" className="btn-primary px-3 py-1.5 text-sm" onClick={() => (reset(), setOpen(true))} disabled={!usable.length}>
        <Plus className="h-4 w-4" /> New post
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={done ? (done.status === "scheduled" ? "Post scheduled" : "Post sent") : "New post"}>
        {done ? (
          <div className="space-y-3">
            {done.status === "scheduled" ? (
              <p className="text-sm">It goes out {new Date(done.scheduledAt!).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}.</p>
            ) : (
              <ul className="space-y-2">
                {done.accountIds.map((id) => {
                  const r = done.results[id];
                  const a = name(id);
                  return (
                    <li key={id} className="flex items-start gap-2 text-sm">
                      {a && <NetworkMark provider={a.provider} picture={a.pictureUrl} size={22} />}
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{a?.name ?? "Account"}</span>
                        <span className="block text-xs text-muted">
                          {r?.status === "done" ? "Posted" : r?.status === "processing" ? "Processing — it goes live in a few minutes" : `Didn’t go: ${r?.error ?? "unknown error"}`}
                          {r?.note ? ` · ${r.note}` : ""}
                        </span>
                      </span>
                      {r?.url && <a className="text-xs text-accent hover:underline" href={r.url} target="_blank" rel="noreferrer">View</a>}
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={reset}>Write another</button>
              <button type="button" className="btn-primary px-3 py-1.5 text-sm" onClick={() => setOpen(false)}>Done</button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <p className="label">Post to</p>
              <div className="flex flex-wrap gap-1.5">
                {usable.map((a) => {
                  const on = picked.includes(a.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setPicked((p) => (on ? p.filter((x) => x !== a.id) : [...p, a.id]))}
                      className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium ${on ? "border-accent bg-accent-tint text-ink" : "border-line bg-card text-muted"}`}
                    >
                      <NetworkMark provider={a.provider} picture={a.pictureUrl} size={18} /> {a.name}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <label className="label" htmlFor="post-text">Text</label>
              <textarea id="post-text" className="input min-h-28" value={text} onChange={(e) => setText(e.target.value)} placeholder="What’s new? A special offer, a new service, photos of recent work…" />
              {Number.isFinite(tightest) && <p className={`num mt-1 text-right text-xs ${text.length > tightest ? "text-red-700" : "text-faint"}`}>{text.length.toLocaleString()} / {tightest.toLocaleString()}</p>}
            </div>
            <div>
              <label className="label" htmlFor="post-link">Link <span className="font-normal text-muted">(optional)</span></label>
              <input id="post-link" className="input" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" />
              {props.bookingUrl && link !== props.bookingUrl && (
                <button type="button" className="mt-1 text-xs text-accent hover:underline" onClick={() => setLink(props.bookingUrl!)}>Use my booking page</button>
              )}
            </div>
            <div>
              <p className="label">Photos or video</p>
              <div className="flex flex-wrap gap-2">
                {files.map((f) => (
                  <div key={f.key} className="relative h-16 w-16 overflow-hidden rounded-md border border-line bg-ground">
                    {f.mime.startsWith("video/") ? (
                      <span className="flex h-full w-full items-center justify-center text-muted"><Video className="h-5 w-5" /></span>
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={f.preview} alt="" className="h-full w-full object-cover" />
                    )}
                    {(!f.path || f.error) && <span className={`absolute inset-x-0 bottom-0 px-1 text-[10px] ${f.error ? "bg-red-700 text-white" : "bg-ink/60 text-white"}`}>{f.error ?? "Uploading…"}</span>}
                    <button type="button" aria-label="Remove" className="absolute right-0.5 top-0.5 rounded bg-card/90 p-0.5" onClick={() => setFiles((xs) => xs.filter((x) => x.key !== f.key))}>
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
                <button type="button" className="flex h-16 w-16 items-center justify-center rounded-md border border-dashed border-line text-muted hover:text-ink" onClick={() => input.current?.click()} aria-label="Add photos or a video">
                  <ImagePlus className="h-5 w-5" />
                </button>
                <input ref={input} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => (add(e.target.files), (e.target.value = ""))} />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <label className="flex items-center gap-1.5"><input type="radio" checked={!later} onChange={() => setLater(false)} className="accent-[var(--accent)]" /> Post now</label>
              <label className="flex items-center gap-1.5"><input type="radio" checked={later} onChange={() => setLater(true)} className="accent-[var(--accent)]" /> Schedule</label>
              {later && <input type="datetime-local" className="input w-auto py-1" value={when} onChange={(e) => setWhen(e.target.value)} />}
            </div>
            {perAccount.some((x) => x.problems.length) && (
              <ul className="space-y-1 rounded-md bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
                {perAccount.flatMap((x) => x.problems.map((p) => <li key={`${x.a.id}${p}`}>{x.a.name}: {p}</li>))}
              </ul>
            )}
            {errors.length > 0 && (
              <ul className="space-y-1 rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setOpen(false)}>Cancel</button>
              <button type="button" className="btn-primary px-3 py-1.5 text-sm" disabled={blocked || pending} onClick={submit}>
                {pending ? (later ? "Scheduling…" : "Posting…") : later ? "Schedule" : `Post to ${picked.length} ${picked.length === 1 ? "account" : "accounts"}`}
              </button>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}
