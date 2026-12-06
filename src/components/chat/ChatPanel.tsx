"use client";

import { useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowUp, Check, ImagePlus, KeyRound, Sparkles, X } from "lucide-react";
import type { ChatImage } from "@/agent/ownerAgent";
import type { BuildPlan, KeyRequest } from "@/agent/types";
import { saveConnectorKey } from "@/app/b/[businessId]/code-actions";
import { Markdown } from "./Markdown";
import { captureComponent } from "@/components/sandbox/captureRegistry";
import type { ChatItem } from "@/agent/transcript";
import type { Message } from "@/agent/ownerAgent";
import type { PendingAction } from "@/agent/types";
import { undoChangeSet } from "@/engine/changeSet";
import { useEdit, type EditMode } from "@/components/edit/EditProvider";
import { resolveConfirmation, resolvePreview, sendOwnerMessage } from "@/app/b/[businessId]/chat-actions";
import { confirmDemoActions, sendDemoMessage } from "@/app/demo/chat-actions";

const SUGGESTIONS = ["What’s booked today?", "Add an “Allergies” field to Clients", "Make the calendar on this page bigger"];

const item = (role: ChatItem["role"], text: string, extra: Partial<ChatItem> = {}): ChatItem => ({
  id: crypto.randomUUID(),
  role,
  text,
  at: new Date().toISOString(),
  ...extra,
});

/** "Ask the assistant" panel, available on every page and aware of which page is open. */
export function ChatPanel({ mode, initialTranscript = [] }: { mode: EditMode; initialTranscript?: ChatItem[] }) {
  const { blueprint, adoptBlueprint, editing } = useEdit();
  const router = useRouter();
  const pathname = usePathname();
  const pageId = pathname.match(/\/p\/([^/]+)/)?.[1];
  const [open, setOpen] = useState(false);
  const [transcript, setTranscript] = useState<ChatItem[]>(initialTranscript);
  const [draft, setDraft] = useState("");
  const [images, setImages] = useState<(ChatImage & { url: string })[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const addFiles = async (files: FileList | File[]) => {
    const all = [...files];
    const picked = all.filter((f) => f.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|heic|heif|bmp)$/i.test(f.name)).slice(0, Math.max(0, 8 - images.length));
    if (!picked.length) {
      if (all.length) setError("That isn’t an image. Attach a PNG or JPEG screenshot.");
      return;
    }
    const ready = await Promise.all(picked.map(shrinkImage));
    const ok = ready.filter((r): r is ChatImage & { url: string } => !!r);
    setError(ok.length < picked.length ? "Couldn’t read one of the images — try a PNG or JPEG screenshot." : null);
    setImages((x) => [...x, ...ok].slice(0, 8));
  };
  // Images from the clipboard: Chrome fills `files`, Safari only `items`.
  const fromClipboard = (data: DataTransfer) => {
    const files = data.files.length ? [...data.files] : [...data.items].filter((i) => i.kind === "file").map((i) => i.getAsFile()).filter((f): f is File => !!f);
    return files.filter((f) => f.type.startsWith("image/"));
  };
  const [busy, startTransition] = useTransition();
  // Demo only: the browser holds the model history and pending actions.
  const demo = useRef<{ history: Message[]; pending: Map<string, PendingAction> }>({ history: [], pending: new Map() });
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [transcript, busy, open]);

  // Self-check: after the assistant writes a component, picture it and send it back (max 2 rounds).
  const round = useRef(0);
  const designs = useRef<ChatImage[]>([]);
  const checked = useRef(new Set<string>());
  const basePath = mode.kind === "server" ? `/b/${mode.businessId}` : "/demo";

  const deliver = (message: string, attached: ChatImage[], shown: string) => {
    setError(null);
    setTranscript((t) => [...t, item("owner", shown)]);
    startTransition(async () => {
      if (mode.kind === "server") {
        const r = await sendOwnerMessage(mode.businessId, pageId, message, attached, shown);
        if (!r.ok) return setError(r.error);
        setTranscript(r.transcript);
        if (r.changed) router.refresh();
        return;
      }
      const r = await sendDemoMessage(blueprint, demo.current.history, message, pageId, attached);
      if (!r.ok) return setError(r.error);
      demo.current.history = r.history;
      r.pending.forEach((p) => demo.current.pending.set(p.id, p));
      setTranscript((t) => [...t, item("assistant", r.response.text, { response: r.response })]);
      if (r.response.changed) adoptBlueprint(r.blueprint);
    });
  };

  const send = (text: string) => {
    const message = text.trim();
    if ((!message && !images.length) || busy) return;
    const attached = images.map(({ mediaType, data }) => ({ mediaType, data }));
    setDraft("");
    setImages([]);
    // A new request from the owner: its images (if any) are the design to check against.
    round.current = 0;
    autoSteps.current = 0;
    // New images start a new design reference; a plain message keeps the screenshots of a build.
    if (attached.length) designs.current = attached;
    deliver(message, attached, attached.length ? `${message}${message ? "\n" : ""}[${attached.length} image${attached.length > 1 ? "s" : ""} attached]` : message);
  };

  // After the owner confirms, work that waited on it carries on by itself (the plan's next step).
  const resume = useRef(false);
  const setResolved = (id: string, resolved: ChatItem["resolved"]) =>
    setTranscript((t) => t.map((i) => (i.id === id ? { ...i, resolved } : i)));

  const act = (chat: ChatItem, action: "keep" | "undo" | "confirm" | "cancel") => {
    setError(null);
    startTransition(async () => {
      if (mode.kind === "server") {
        const r =
          action === "keep" || action === "undo"
            ? await resolvePreview(mode.businessId, chat.id, action)
            : await resolveConfirmation(mode.businessId, chat.id, action);
        if (!r.ok) return setError(r.error);
        if (action === "confirm" && chat.response?.plan) {
          resume.current = true;
          autoSteps.current = 0;
        }
        setTranscript(r.transcript);
        if (r.changed) router.refresh();
        return;
      }
      // Demo: everything happens on the browser's copy.
      if (action === "keep") return setResolved(chat.id, "kept");
      if (action === "undo") {
        const undo = chat.response?.preview?.undo;
        if (undo && "inverse" in undo) {
          try {
            adoptBlueprint(undoChangeSet(blueprint, undo.inverse, { confirmed: true }).blueprint);
          } catch (e) {
            return setError(e instanceof Error ? e.message : "Couldn’t undo.");
          }
        }
        demo.current.history.push({ role: "user", content: `[The owner undid this change: ${chat.response?.preview?.summary}]` });
        return setResolved(chat.id, "undone");
      }
      const actions = (chat.response?.confirm?.actionIds ?? []).map((id) => demo.current.pending.get(id)).filter((a): a is PendingAction => !!a);
      if (action === "cancel") {
        demo.current.history.push({ role: "user", content: `[The owner cancelled: ${chat.response?.confirm?.items.join("; ")}]` });
        return setResolved(chat.id, "cancelled");
      }
      const r = await confirmDemoActions(blueprint, actions);
      if (!r.ok) return setError(r.error);
      adoptBlueprint(r.blueprint);
      demo.current.history.push({ role: "user", content: r.notes.join("\n") });
      if (chat.response?.plan) resume.current = true;
      setResolved(chat.id, r.notes.some((n) => n.includes("failed")) ? "failed" : "confirmed");
    });
  };

  // Multi-step builds (recreating an app): keep going until every step of the plan is done.
  const plan = useRef<BuildPlan | null>(null);
  const autoSteps = useRef(0);
  const stalled = useRef({ key: "", count: 0 });
  // Only the screenshots the step being built needs (saves tokens); all of them when it doesn't say.
  const building = useRef<BuildPlan["steps"][number] | null>(null);
  const designsFor = (step: BuildPlan["steps"][number] | null | undefined) => {
    const picked = step?.images?.map((n) => designs.current[n - 1]).filter((x): x is ChatImage => !!x) ?? [];
    return picked.length ? picked : designs.current;
  };
  const continuePlan = useEffectEvent(() => {
    const next = plan.current?.steps.find((s) => !s.done);
    if (!next || autoSteps.current >= 15) return;
    // Stop if the same step keeps coming back without progress (the owner can say "continue").
    const key = JSON.stringify(plan.current?.steps.map((s) => s.done));
    stalled.current = stalled.current.key === key ? { key, count: stalled.current.count + 1 } : { key, count: 0 };
    if (stalled.current.count >= 2) return;
    autoSteps.current += 1;
    round.current = 0;
    building.current = next;
    const shots = designsFor(next);
    deliver(
      `[Automatic] Continue the plan "${plan.current!.goal}": do the next step now — ${next.title}.${shots.length ? ` The screenshot${shots.length > 1 ? "s for this step are" : " for this step is"} attached again.` : ""}`,
      shots,
      `Next: ${next.title}…`,
    );
  });

  const undoBrokenChange = useEffectEvent(() => {
    const change = [...transcript].reverse().find((i) => i.role === "assistant" && i.response?.preview && !i.resolved);
    if (change) act(change, "undo");
    setError("The new screen kept failing to load, so I undid that change. Try asking again, maybe with a bit more detail.");
  });

  // Self-check of the component just written; if it can't be pictured, the build simply moves on.
  const selfCheck = useEffectEvent(async (target: { componentId: string; pageId?: string }) => {
    if (target.pageId && target.pageId !== pageId) router.push(`${basePath}/p/${target.pageId}`);
    const shot = await captureComponent(target.componentId);
    if (!shot) return continuePlan();
    const picture: ChatImage | null = shot.image ? { mediaType: "image/jpeg", data: shot.image.slice(shot.image.indexOf(",") + 1) } : null;
    if (shot.crash) {
      // A screen that crashes is never left in place: the assistant gets two tries, then it's undone.
      if (round.current >= 2) return undoBrokenChange();
      round.current += 1;
      return deliver(
        `[Automatic check] The component you just wrote (${target.componentId}) crashed when it rendered: "${shot.crash}". Fix it now with write_component (same id); make it handle empty data and missing values.`,
        picture ? [picture] : [],
        "Fixing an error in the new screen…",
      );
    }
    if (round.current >= 2 || !picture) return continuePlan();
    round.current += 1;
    const shots = designsFor(building.current ?? plan.current?.steps.find((s) => !s.done));
    const withDesign = shots.length ? ` The owner's design${shots.length > 1 ? "s follow" : " follows"} it.` : "";
    deliver(`[Automatic check] The first image is how the component you just wrote (${target.componentId}) renders right now.${withDesign} Compare and fix anything that's off, or confirm briefly.`, [picture, ...shots].slice(0, 8), "Checking how it looks…");
  });


  useEffect(() => {
    if (busy) return;
    const last = transcript.at(-1);
    if (resume.current && last?.resolved === "confirmed") {
      resume.current = false;
      return continuePlan();
    }
    if (!last || last.role !== "assistant" || checked.current.has(last.id)) return;
    checked.current.add(last.id);
    if (last.response?.plan) plan.current = last.response.plan;
    if (last.response?.allowanceUsed) return; // out of AI allowance: nothing carries on by itself
    if (last.response?.confirm && !last.resolved) return; // waits for the owner
    const verify = last.response?.verify;
    if (verify?.length) void selfCheck(verify[0]);
    else continuePlan();
  }, [transcript, busy]);


  // Right after onboarding with "Something else": the owner's own description builds the app.
  // The ?build= text is taken off the address first, so a reload never starts it twice.
  const startBuild = useEffectEvent(() => {
    if (mode.kind !== "server") return;
    const url = new URL(window.location.href);
    const about = url.searchParams.get("build")?.trim();
    if (!about) return;
    url.searchParams.delete("build");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    setOpen(true);
    deliver(
      `Build my app from what I wrote when I signed up:\n\n"${about.slice(0, 600)}"\n\nThe app is empty right now. Make a short plan with plan_build, then build it step by step with the standard building blocks (tables with the right fields and choices, boards, calendars, lists, record pages, a useful first page) — no custom components unless something can't be done with blocks. Add starter records for anything I listed by name. Tell me briefly what you built at the end.`,
      [],
      about,
    );
  });
  useEffect(() => {
    const t = setTimeout(startBuild, 0);
    return () => clearTimeout(t);
  }, []);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`btn-primary fixed bottom-5 right-5 z-30 shadow-pop! ${editing ? "hidden" : ""}`}
      >
        <Sparkles className="h-4 w-4" /> Ask the assistant
      </button>
    );
  }

  return (
    <aside
      className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-card md:inset-auto md:bottom-4 md:right-4 md:top-4 md:w-[400px] md:rounded-xl md:border md:border-line md:shadow-pop"
      aria-label="Assistant"
      // Drop images anywhere on the panel.
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void addFiles(e.dataTransfer.files);
      }}
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4">
        <Sparkles className="h-3.5 w-3.5 text-accent" />
        <h2 className="flex-1 text-sm font-semibold">Assistant</h2>
        <button type="button" className="rounded-md p-1.5 text-muted hover:bg-ink/[0.05] hover:text-ink" onClick={() => setOpen(false)} aria-label="Close assistant">
          <X className="h-4 w-4" />
        </button>
      </header>

      <div ref={listRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4" aria-live="polite">
        {transcript.length === 0 && (
          <div className="space-y-2">
            <p className="mb-3 text-sm text-muted">Ask about your business, or tell me what to change. I can see the page you’re on.</p>
            {SUGGESTIONS.map((s) => (
              <button key={s} type="button" className="block w-full rounded-md border border-line px-3 py-2 text-left text-[13px] text-muted hover:border-[color-mix(in_srgb,var(--ink)_22%,var(--line))] hover:text-ink" onClick={() => send(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        {transcript.map((m) => (
          <ChatBubble key={m.id} item={m} busy={busy} onAction={(a) => act(m, a)} businessId={mode.kind === "server" ? mode.businessId : null} onKeySaved={(k) => deliver(`[The owner saved the key for ${k.label} (${k.connectorId}). Carry on: test the connection and finish setting it up.]`, [], `Key for ${k.label} saved`)} />
        ))}
        {busy && <p className="text-[13px] text-faint" role="status">Thinking…</p>}
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800" role="alert">{error}</p>}
      </div>

      {images.length > 0 && (
        <ul className="flex gap-2 border-t border-line px-3 pt-3" aria-label="Attached images">
          {images.map((im, i) => (
            <li key={im.url} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- local preview of an attached image */}
              <img src={im.url} alt="" className="h-12 w-12 rounded-md border border-line object-cover" />
              <button type="button" className="absolute -right-1.5 -top-1.5 rounded-full bg-ink p-0.5 text-ground" onClick={() => setImages((x) => x.filter((_, j) => j !== i))} aria-label="Remove image">
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex items-end gap-2 border-t border-line p-3"
        onPaste={(e) => {
          const files = fromClipboard(e.clipboardData);
          if (files.length) {
            e.preventDefault();
            void addFiles(files);
          }
        }}
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { if (e.target.files) void addFiles(e.target.files); e.target.value = ""; }} />
        <button type="button" className="h-[38px] w-[38px] shrink-0 rounded-md p-0 text-muted hover:bg-ink/[0.05] hover:text-ink disabled:opacity-40" onClick={() => fileRef.current?.click()} disabled={busy || images.length >= 8} aria-label="Attach an image" title="Attach a design or screenshot">
          <ImagePlus className="mx-auto h-4 w-4" />
        </button>
        <textarea
          className="input max-h-40 min-h-[38px] resize-none"
          rows={1}
          placeholder="Ask or tell me what to change…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(draft);
            }
          }}
          aria-label="Message"
          maxLength={4000}
        />
        <button className="btn-primary h-[38px] w-[38px] shrink-0 p-0" disabled={busy || (!draft.trim() && !images.length)} aria-label="Send">
          <ArrowUp className="h-4 w-4" />
        </button>
      </form>
    </aside>
  );
}

const RESOLVED_LABEL: Record<NonNullable<ChatItem["resolved"]>, string> = {
  kept: "Kept",
  undone: "Undone",
  confirmed: "Done",
  cancelled: "Cancelled",
  failed: "Didn’t work",
};

function ChatBubble({ item: m, busy, onAction, businessId, onKeySaved }: { item: ChatItem; busy: boolean; onAction: (a: "keep" | "undo" | "confirm" | "cancel") => void; businessId: string | null; onKeySaved: (k: KeyRequest) => void }) {
  if (m.role === "owner") {
    return <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-lg bg-accent-tint px-3 py-2 text-sm text-ink">{m.text}</p>;
  }
  const r = m.response;
  return (
    <div className="space-y-2">
      <Markdown text={m.text} data-role="assistant-text" className="text-sm leading-relaxed" />
      {r?.preview && (
        <div className="rounded-lg border border-line bg-card p-3 text-sm">
          <p className="mb-1 text-[13px] font-semibold">{r.preview.summary}</p>
          <ul className="mb-3 list-disc space-y-0.5 pl-5 text-[13px] text-muted">
            {r.preview.ops.slice(0, 8).map((o, i) => <li key={i}>{o.description}</li>)}
            {r.preview.ops.length > 8 && <li>…and <span className="num">{r.preview.ops.length - 8}</span> more</li>}
          </ul>
          {m.resolved ? <Resolved value={m.resolved} /> : (
            <div className="flex gap-2">
              <button type="button" className="btn-primary px-3 py-1 text-[13px]" disabled={busy} onClick={() => onAction("keep")}>Keep</button>
              <button type="button" className="btn-ghost px-3 py-1 text-[13px]" disabled={busy} onClick={() => onAction("undo")}>Undo</button>
            </div>
          )}
        </div>
      )}
      {r?.keyRequest && <KeyCard request={r.keyRequest} businessId={businessId} busy={busy} onSaved={onKeySaved} />}
      {r?.confirm && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
          <p className="mb-1 flex items-center gap-1.5 text-[13px] font-semibold text-amber-900"><span aria-hidden className="h-1.5 w-1.5 rounded-[2px] bg-warn" />Needs your OK</p>
          <ul className="mb-3 list-disc space-y-0.5 pl-5 text-[13px]">
            {r.confirm.items.map((i, k) => <li key={k}>{i}</li>)}
          </ul>
          {m.resolved ? <Resolved value={m.resolved} /> : (
            <div className="flex gap-2">
              <button type="button" className="btn-primary px-3 py-1 text-[13px]" disabled={busy} onClick={() => onAction("confirm")}>Confirm</button>
              <button type="button" className="btn-ghost px-3 py-1 text-[13px]" disabled={busy} onClick={() => onAction("cancel")}>Cancel</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The key a connected app needs. It goes straight from this form to encrypted storage (server
 * action), never into the conversation, so the assistant never sees it.
 */
function KeyCard({ request: k, businessId, busy, onSaved }: { request: KeyRequest; businessId: string | null; busy: boolean; onSaved: (k: KeyRequest) => void }) {
  const [value, setValue] = useState("");
  const [state, setState] = useState<{ ok?: boolean; message?: string }>({});
  const [saving, startSaving] = useTransition();
  const save = () =>
    startSaving(async () => {
      if (!businessId) return setState({ ok: false, message: "Keys can’t be saved in the demo." });
      const r = await saveConnectorKey(businessId, k.connectorId, value);
      setState(r);
      if (r.ok) {
        setValue("");
        onSaved(k);
      }
    });
  return (
    <div className="rounded-lg border border-line bg-card p-3 text-sm">
      <p className="mb-1 flex items-center gap-1.5 text-[13px] font-semibold"><KeyRound className="h-3.5 w-3.5 text-accent" />{k.label} key</p>
      {k.howTo && <p className="mb-2 text-[13px] text-muted">{k.howTo}</p>}
      {state.ok ? <Resolved value="confirmed" label={state.message} /> : (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <input className="input flex-1 text-[13px]" type="password" autoComplete="off" spellCheck={false} placeholder="Paste the key" aria-label={`${k.label} key`} value={value} onChange={(e) => setValue(e.target.value)} />
          <button type="submit" className="btn-primary px-3 py-1 text-[13px]" disabled={busy || saving || !value.trim()}>Save</button>
        </form>
      )}
      {!state.ok && <p className={`mt-1.5 text-xs ${state.ok === false ? "text-bad" : "text-faint"}`}>{state.message ?? `Stored encrypted and only sent to ${k.host}. The assistant never sees it.`}</p>}
    </div>
  );
}

function Resolved({ value, label }: { value: NonNullable<ChatItem["resolved"]>; label?: string }) {
  return (
    <p className="flex items-center gap-1.5 text-xs font-medium text-muted">
      <Check className="h-3.5 w-3.5" /> {label ?? RESOLVED_LABEL[value]}
    </p>
  );
}

/** Scales an image down (longest side 1280px, JPEG) so a few fit in one message. */
async function shrinkImage(file: File): Promise<(ChatImage & { url: string }) | null> {
  try {
    // createImageBitmap where available; an <img> otherwise (older Safari, some formats).
    const bitmap: { width: number; height: number } & CanvasImageSource = await createImageBitmap(file).catch(
      () =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = URL.createObjectURL(file);
        }),
    );
    const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", 0.82);
    return { mediaType: "image/jpeg", data: url.slice(url.indexOf(",") + 1), url };
  } catch {
    return null;
  }
}
