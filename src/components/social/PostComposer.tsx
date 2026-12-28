"use client";

import { useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { MAX_POST_TEXT, postProblems } from "@/integrations/metaPublish";
import { prepareSocialPhoto } from "@/lib/socialPhoto";
import { toWebImage } from "@/lib/heic";

type Target = "facebook" | "instagram";
type Result = { ok: true; id: string; url: string | null } | { ok: false; error: string };

const LABEL: Record<Target, string> = { facebook: "Facebook Page", instagram: "Instagram" };

/** New post: write once, add a photo, pick Facebook, Instagram or both, and post now. */
export function PostComposer(props: {
  places: { facebook: string | null; instagram: string | null };
  upload: (name: string, size: number, mime: string) => Promise<{ path: string; url: string } | { error: string }>;
  publish: (v: { text: string; link?: string | null; photoPath?: string | null; targets: Target[] }) => Promise<{ results?: Partial<Record<Target, Result>>; error?: string }>;
}) {
  const [text, setText] = useState("");
  const [link, setLink] = useState("");
  const [photo, setPhoto] = useState<{ path: string; preview: string } | null>(null);
  const [picked, setPicked] = useState<Record<Target, boolean>>({ facebook: !!props.places.facebook, instagram: false });
  const [busy, setBusy] = useState<"photo" | "post" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Partial<Record<Target, Result>> | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const targets = (Object.keys(picked) as Target[]).filter((t) => picked[t] && props.places[t]);
  const problems = postProblems({ text, link: link.trim() || null, photo: !!photo, facebook: targets.includes("facebook"), instagram: targets.includes("instagram") });

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy("photo");
    setError(null);
    try {
      const web = await toWebImage(f);
      const jpeg = await prepareSocialPhoto(web, f.name);
      const t = await props.upload(jpeg.name, jpeg.size, jpeg.type);
      if ("error" in t) throw new Error(t.error);
      const r = await fetch(t.url, { method: "PUT", body: jpeg, headers: { "content-type": jpeg.type } }).catch(() => null);
      if (!r?.ok) throw new Error("Couldn’t upload the photo.");
      setPhoto({ path: t.path, preview: URL.createObjectURL(jpeg) });
      if (props.places.instagram) setPicked((p) => ({ ...p, instagram: true }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t add the photo.");
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  };

  const removePhoto = () => {
    setPhoto(null);
    setPicked((p) => ({ ...p, instagram: false }));
  };

  const post = async () => {
    if (problems.length || !targets.length) return;
    setBusy("post");
    setError(null);
    const r = await props.publish({ text, link: link.trim() || null, photoPath: photo?.path ?? null, targets });
    setBusy(null);
    if (r.error) return setError(r.error);
    setDone(r.results ?? {});
    if (Object.values(r.results ?? {}).every((x) => x?.ok)) {
      setText("");
      setLink("");
      setPhoto(null);
      setPicked({ facebook: !!props.places.facebook, instagram: false });
    }
  };

  const none = !props.places.facebook && !props.places.instagram;
  if (none) return <div className="rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">Connect your Facebook Page or Instagram in Settings › Integrations › Marketing to post from here.</div>;

  return (
    <div className="card p-4">
      <label htmlFor="post-text" className="text-sm font-semibold">What’s new?</label>
      <textarea
        id="post-text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={6}
        maxLength={MAX_POST_TEXT}
        placeholder="An offer, a finished job, opening hours over the holidays…"
        className="mt-1.5 w-full resize-y rounded-md border border-line bg-ground px-3 py-2 text-sm"
      />
      <p className="mt-1 text-right text-xs text-muted">{text.length.toLocaleString("en-CA")} / {MAX_POST_TEXT.toLocaleString("en-CA")}</p>

      <label htmlFor="post-link" className="mt-2 block text-sm font-semibold">Link <span className="font-normal text-muted">(optional)</span></label>
      <input id="post-link" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" inputMode="url" className="mt-1.5 w-full rounded-md border border-line bg-ground px-3 py-2 text-sm" />

      <div className="mt-3">
        {photo ? (
          <div className="relative inline-block">
            {/* eslint-disable-next-line @next/next/no-img-element -- local preview of the picked photo */}
            <img src={photo.preview} alt="" className="h-32 rounded-md border border-line object-cover" />
            <button type="button" onClick={removePhoto} aria-label="Remove photo" className="absolute right-1 top-1 cursor-pointer rounded bg-ink/70 p-0.5 text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => input.current?.click()} disabled={busy !== null} className="btn-ghost inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-sm">
            <ImagePlus className="h-4 w-4" /> {busy === "photo" ? "Adding photo…" : "Add a photo"}
          </button>
        )}
        <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      </div>

      <fieldset className="mt-4">
        <legend className="text-sm font-semibold">Post to</legend>
        <div className="mt-1.5 grid gap-1.5">
          {(["facebook", "instagram"] as Target[]).map((t) => {
            const name = props.places[t];
            const needsPhoto = t === "instagram" && !photo;
            return (
              <label key={t} className={`flex items-center gap-2 text-sm ${!name || needsPhoto ? "text-muted" : "cursor-pointer"}`}>
                <input type="checkbox" checked={picked[t] && !!name && !needsPhoto} disabled={!name || needsPhoto} onChange={(e) => setPicked((p) => ({ ...p, [t]: e.target.checked }))} />
                {LABEL[t]}
                <span className="text-xs text-muted">{!name ? "not connected" : needsPhoto ? `${name} · add a photo to post here` : name}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {error && <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800">{error}</p>}
      {done && (
        <div className="mt-3 grid gap-1.5">
          {(Object.entries(done) as [Target, Result][]).map(([t, r]) => (
            <p key={t} className={`rounded-md px-3 py-2 text-[13px] ${r.ok ? "bg-accent-tint text-accent" : "bg-red-50 text-red-800"}`}>
              {r.ok ? <>Posted on {LABEL[t]}.{r.url && <a href={r.url} target="_blank" rel="noreferrer" className="ml-1 underline">Open it</a>}</> : <>{LABEL[t]} didn’t post: {r.error}</>}
            </p>
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={post} disabled={busy !== null || problems.length > 0} className="btn-primary cursor-pointer px-4 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-50">
          {busy === "post" ? "Posting…" : targets.length ? `Post to ${targets.map((t) => LABEL[t]).join(" and ")} now` : "Post"}
        </button>
        {problems.length > 0 && (text || photo || link) && <span className="text-xs text-muted">{problems[0]}</span>}
      </div>
    </div>
  );
}
