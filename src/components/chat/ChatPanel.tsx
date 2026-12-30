"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { toWebImage } from "@/lib/heic";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, ArrowUp, Check, History, ImagePlus, Mic, Scissors, Square, X } from "lucide-react";
import { BrandMark } from "@/components/brand/Brand";
import { Needle, StitchedTick } from "@/components/brand/SewingIcons";
import type { ChatImage } from "@/agent/ownerAgent";
import type { BuildPlan } from "@/agent/types";
import { Markdown } from "./Markdown";
import { captureComponent } from "@/components/sandbox/captureRegistry";
import type { ChatItem } from "@/agent/transcript";
import type { Message } from "@/agent/ownerAgent";
import type { PendingAction } from "@/agent/types";
import { undoChangeSet } from "@/engine/changeSet";
import { useEdit, type EditMode } from "@/components/edit/EditProvider";
import { continueInFreshChat, deleteChat, listChats, openChat, renameChat, resolveConfirmation, resolvePreview, sendOwnerMessage } from "@/app/b/[businessId]/chat-actions";
import type { ChatSummary } from "@/server/ownerChat";
import { chatTitle } from "@/agent/transcript";
import { imageTiles } from "@/lib/imageTiles";
import { confirmDemoActions, sendDemoMessage } from "@/app/demo/chat-actions";
import { SitePreviewCard } from "./SitePreviewCard";
import { openSiteSetup, setupEditedByAssistant } from "./siteSetupBridge";
import { ASK_ASSISTANT, DOCK_ASSISTANT, askedMessage, type AskAssistant, type AssistantDock } from "./askAssistant";
import { createPortal } from "react-dom";
import { useDictation } from "./dictation";

const SUGGESTIONS = ["What’s booked today?", "Add an “Allergies” field to Clients", "Make the calendar on this page bigger"];

const item = (role: ChatItem["role"], text: string, extra: Partial<ChatItem> = {}): ChatItem => ({
  id: crypto.randomUUID(),
  role,
  text,
  at: new Date().toISOString(),
  ...extra,
});

/**
 * "Ask the assistant" panel, available on every page and aware of which page is open. The owner
 * keeps separate chats (content ideas apart from a landing page): New chat starts a fresh one,
 * History lists them. Each chat has its own model history.
 */
export function ChatPanel({ mode, initialTranscript = [], initialChatId = null, initialTitle = null }: { mode: EditMode; initialTranscript?: ChatItem[]; initialChatId?: string | null; initialTitle?: string | null }) {
  const { blueprint, adoptBlueprint, editing } = useEdit();
  const router = useRouter();
  const pathname = usePathname();
  const pageId = pathname.match(/\/p\/([^/]+)/)?.[1];
  const [open, setOpen] = useState(false);
  // A column of its own on a screen that asks for one (the website review), instead of floating.
  const [dock, setDock] = useState<AssistantDock | null>(null);
  const [transcript, setTranscript] = useState<ChatItem[]>(initialTranscript);
  // The open chat (null: a new one, saved with its first message). A ref too, for automatic follow-ups.
  const [chatId, setChatIdState] = useState<string | null>(initialChatId);
  const chatRef = useRef(initialChatId);
  const setChatId = (id: string | null) => {
    chatRef.current = id;
    setChatIdState(id);
  };
  const [title, setTitle] = useState<string | null>(initialTitle);
  // Long chats the owner chose to keep going in: the fresh-chat offer stays away for them.
  const [keptLong, setKeptLong] = useState<string[]>(readKeptLong);
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  const [showList, setShowList] = useState(false);
  const [draft, setDraft] = useState("");
  // Talking instead of typing: the words fill the message box as they are said.
  const voice = useDictation(setDraft);
  const [images, setImages] = useState<(ChatImage & { url: string })[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  // The message box grows with what's typed (up to about ten lines, then it scrolls).
  const boxRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, 240)}px`;
  }, [draft]);
  const [error, setError] = useState<string | null>(null);
  // A message the AI couldn't answer (busy, or paused on our side): kept so it can go again as is.
  const [retry, setRetry] = useState<{ message: string; attached: ChatImage[]; shown: string; bubbleId: string } | null>(null);
  const addFiles = async (files: FileList | File[]) => {
    const all = [...files];
    const picked = all.filter((f) => f.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|heic|heif|bmp)$/i.test(f.name)).slice(0, Math.max(0, 8 - images.length));
    if (!picked.length) {
      if (all.length) setError("That isn’t an image. Attach a PNG or JPEG screenshot.");
      return;
    }
    // A long page design goes as a few readable pieces; each counts toward the 8 a message carries.
    let room = 8 - images.length;
    const ok: (ChatImage & { url: string })[] = [];
    let failed = false;
    for (const f of picked) {
      if (room <= 0) break;
      const parts = await shrinkImage(f, Math.min(6, room));
      if (!parts.length) failed = true;
      ok.push(...parts);
      room -= parts.length;
    }
    setError(failed ? "Couldn’t read one of the images — try a PNG or JPEG screenshot." : null);
    setImages((x) => [...x, ...ok].slice(0, 8));
  };
  // Images from the clipboard: Chrome fills `files`, Safari only `items`.
  const fromClipboard = (data: DataTransfer) => {
    const files = data.files.length ? [...data.files] : [...data.items].filter((i) => i.kind === "file").map((i) => i.getAsFile()).filter((f): f is File => !!f);
    return files.filter((f) => f.type.startsWith("image/"));
  };
  // Assistant turns run outside React transitions on purpose. React holds every pending transition
  // until all of them finish, so a build step that takes a minute would also hold back the owner's
  // own clicks, like opening Settings, until it was done.
  const [running, setRunning] = useState(0);
  const busy = running > 0;
  const runTurn = (work: () => Promise<void>) => {
    setRunning((n) => n + 1);
    void work()
      .catch((e) => {
        console.error("assistant", e);
        setError("Something went wrong. Try again in a moment.");
      })
      .finally(() => setRunning((n) => n - 1));
  };
  // Demo only: the browser holds the model history and pending actions.
  const demo = useRef<{ history: Message[]; pending: Map<string, PendingAction> }>({ history: [], pending: new Map() });
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [transcript, busy, open]);

  // Self-check: after the assistant writes a component, picture it and send it back (max 2 rounds).
  const round = useRef(0);
  const designs = useRef<ChatImage[]>([]);
  // Replies already in the chat when the page loads have had their checks: a reload never runs them
  // again (it used to pull the owner back to the website page on every visit).
  const checked = useRef(new Set<string>(initialTranscript.map((i) => i.id)));
  const basePath = mode.kind === "server" ? `/b/${mode.businessId}` : "/demo";
  // Only the latest reply that left website changes waiting shows the preview link and Publish.
  const lastSitePreview = [...transcript].reverse().find((i) => i.role === "assistant" && i.response?.sitePreview)?.id;
  // Where the owner is now, and where they were when the last message went. A build only moves them
  // to the screen it's checking if they're still where they were: someone who went to Settings
  // mid-build stays there.
  const here = useRef(pathname);
  useEffect(() => {
    here.current = pathname;
  }, [pathname]);
  const sentFrom = useRef(pathname);

  const deliver = (message: string, attached: ChatImage[], shown: string) => {
    setError(null);
    setRetry(null);
    sentFrom.current = here.current;
    const bubble = item("owner", shown);
    setTranscript((t) => [...t, bubble]);
    // Nothing was saved for a failed message, so sending it again repeats nothing.
    const failed = (r: { error: string; retry?: boolean }) => {
      setError(r.error);
      if (r.retry) setRetry({ message, attached, shown, bubbleId: bubble.id });
    };
    runTurn(async () => {
      if (mode.kind === "server") {
        // The website setup the owner has open (not saved yet), so the assistant can work on it.
        const setup = openSiteSetup();
        const r = await sendOwnerMessage(mode.businessId, chatRef.current, pageId, message, attached, shown, setup);
        if (!r.ok) return failed(r);
        setChatId(r.chatId);
        setTranscript(r.transcript);
        const edited = r.transcript.at(-1)?.response?.siteSetup;
        if (setup && edited) setupEditedByAssistant(edited);
        if (r.changed) router.refresh();
        return;
      }
      const r = await sendDemoMessage(blueprint, demo.current.history, message, pageId, attached);
      if (!r.ok) return failed(r);
      demo.current.history = r.history;
      r.pending.forEach((p) => demo.current.pending.set(p.id, p));
      setTranscript((t) => [...t, item("assistant", r.response.text, { response: r.response })]);
      if (r.response.changed) adoptBlueprint(r.blueprint);
    });
  };

  const sendAgain = () => {
    if (!retry || busy) return;
    setTranscript((t) => t.filter((i) => i.id !== retry.bubbleId));
    deliver(retry.message, retry.attached, retry.shown);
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
    runTurn(async () => {
      if (mode.kind === "server") {
        const r =
          !chatRef.current
            ? ({ ok: false, error: "This chat wasn’t saved." } as const)
            : action === "keep" || action === "undo"
              ? await resolvePreview(mode.businessId, chatRef.current, chat.id, action)
              : await resolveConfirmation(mode.businessId, chatRef.current, chat.id, action);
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
  const selfCheck = useEffectEvent(async (target: { componentId: string; pageId?: string; site?: boolean; sitePage?: string }) => {
    // The owner went somewhere else while this step ran: don't pull them back for the picture.
    if (here.current !== sentFrom.current && (target.site || (target.pageId && target.pageId !== pageId))) return continuePlan();
    // Website sections are pictured in Settings › Website, which shows the site (or the landing page) as visitors see it.
    if (target.site) router.push(`${basePath}/website${target.sitePage ? `?page=${target.sitePage}` : ""}`);
    else if (target.pageId && target.pageId !== pageId) router.push(`${basePath}/p/${target.pageId}`);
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
    if (last.response?.problem) return; // the AI stopped partway: the owner says when to carry on
    if (last.response?.confirm && !last.resolved) return; // waits for the owner
    const verify = last.response?.verify;
    if (verify?.length) void selfCheck(verify[0]);
    else continuePlan();
  }, [transcript, busy]);


  // Another screen hands over a message (the website editor's comments): send it, or queue it in the box while busy.
  const onAsk = useEffectEvent((e: Event) => {
    const ask = (e as CustomEvent<AskAssistant>).detail;
    if (!ask) return;
    e.preventDefault();
    setOpen(true);
    if (!ask.message) return; // only asked to open (the full-screen website editor covers the button)
    if (busy || ask.draft) return setDraft(ask.message);
    round.current = 0;
    deliver(ask.message, [], ask.shown ?? ask.message);
  });
  useEffect(() => {
    const on = (e: Event) => onAsk(e);
    window.addEventListener(ASK_ASSISTANT, on);
    return () => window.removeEventListener(ASK_ASSISTANT, on);
  }, []);
  useEffect(() => {
    const on = (e: Event) => {
      e.preventDefault();
      const d = (e as CustomEvent<AssistantDock | null>).detail ?? null;
      setDock(d);
      setOpen(!!d);
    };
    window.addEventListener(DOCK_ASSISTANT, on);
    return () => window.removeEventListener(DOCK_ASSISTANT, on);
  }, []);

  // Right after onboarding with "Something else": the owner's own description builds the app.
  // The ?build= text is taken off the address first, so a reload never starts it twice.
  const startBuild = useEffectEvent(() => {
    if (mode.kind !== "server") return;
    const url = new URL(window.location.href);
    const about = url.searchParams.get("build")?.trim();
    // Or: what they asked for under "Other" when they signed up (?also=), built into the template's app.
    const also = url.searchParams.get("also")?.trim();
    if (!about && also) {
      url.searchParams.delete("also");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
      setOpen(true);
      deliver(askedMessage(also), [], `Add what I asked for: ${also.slice(0, 300)}`);
      return;
    }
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

  // ---- separate chats ----
  /** Shows a chat's messages without anything in them running again (checks, plan steps). */
  const show = (id: string | null, items: ChatItem[]) => {
    items.forEach((i) => checked.current.add(i.id));
    plan.current = null;
    building.current = null;
    designs.current = [];
    round.current = 0;
    resume.current = false;
    demo.current = { history: [], pending: new Map() };
    setChatId(id);
    setTranscript(items);
    setTitle(null);
    setError(null);
    setShowList(false);
  };
  const newChat = () => {
    if (!busy) show(null, []);
  };
  const openList = () => {
    if (mode.kind !== "server" || busy) return;
    setShowList(true);
    setError(null);
    runTurn(async () => {
      const r = await listChats(mode.businessId);
      if (!r.ok) return setError(r.error);
      setChats(r.chats);
    });
  };
  const pick = (id: string) => {
    if (mode.kind !== "server" || busy) return;
    if (id === chatId) return setShowList(false);
    runTurn(async () => {
      const r = await openChat(mode.businessId, id);
      if (!r.ok) return setError(r.error);
      show(r.chatId, r.transcript);
      if (r.title) setTitle(r.title);
    });
  };
  // A long chat carries on in a fresh one that starts with short notes of it.
  const freshChat = () => {
    const from = chatRef.current;
    if (mode.kind !== "server" || !from || busy) return;
    setError(null);
    runTurn(async () => {
      const r = await continueInFreshChat(mode.businessId, from);
      if (!r.ok) return setError(r.error);
      show(r.chatId, r.transcript);
      if (r.title) setTitle(r.title);
    });
  };
  const keepLong = () => {
    const id = chatRef.current;
    if (!id) return;
    setKeptLong((x) => {
      const next = [...x.filter((c) => c !== id), id].slice(-50);
      try {
        localStorage.setItem(KEPT_LONG_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };
  const lastReply = [...transcript].reverse().find((i) => i.role === "assistant");
  const offerFresh =
    mode.kind === "server" &&
    !!chatId &&
    !!lastReply?.response?.longChat &&
    !keptLong.includes(chatId) &&
    // Not in the middle of a build that carries on by itself.
    !lastReply.response.plan?.steps.some((st) => !st.done);
  const remove = (id: string) => {
    if (mode.kind !== "server" || busy) return;
    runTurn(async () => {
      const r = await deleteChat(mode.businessId, id);
      if (!r.ok) return setError(r.error);
      setChats((x) => x?.filter((c) => c.id !== id) ?? null);
      if (id === chatId) {
        show(null, []);
        setShowList(true);
      }
    });
  };
  const rename = (name: string) => {
    const id = chatRef.current;
    const clean = name.replace(/\s+/g, " ").trim().slice(0, 80);
    if (mode.kind !== "server" || !id || !clean) return;
    setTitle(clean);
    void renameChat(mode.businessId, id, clean).then((r) => !r.ok && setError(r.error));
  };
  const shownTitle = title ?? (transcript.length ? chatTitle(transcript) : "New chat");

  // A screenshot pasted while the chat is open goes to the chat even when the cursor isn't in
  // its message box (it used to be dropped silently) — unless another field on the page has focus.
  const addFilesRef = useRef(addFiles);
  useEffect(() => {
    addFilesRef.current = addFiles;
  });
  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      if (!e.clipboardData || e.defaultPrevented) return;
      const el = document.activeElement as HTMLElement | null;
      const inPanel = !!el?.closest('[aria-label="Assistant"]');
      const editing = !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
      if (editing && !inPanel) return;
      const files = fromClipboard(e.clipboardData);
      if (!files.length) return;
      e.preventDefault();
      void addFilesRef.current(files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [open]);

  if (!open && !dock) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`btn-primary fixed bottom-5 right-5 z-30 shadow-pop! max-sm:h-12 max-sm:w-12 max-sm:rounded-full max-sm:p-0 ${editing ? "hidden" : ""}`}
      >
        <BrandMark size={20} className="shrink-0 rounded-[5px] ring-1 ring-[rgb(244_239_230/0.35)]" />
        <span className="max-sm:sr-only">Ask the assistant</span>
      </button>
    );
  }

  const panel = (
    <aside
      className={dock ? "flex h-full min-h-0 flex-col overflow-hidden bg-card" : "fixed inset-0 z-40 flex flex-col overflow-hidden bg-card md:inset-auto md:bottom-4 md:right-4 md:top-4 md:w-[400px] md:rounded-xl md:border md:border-line md:shadow-pop"}
      aria-label="Assistant"
      // Drop images anywhere on the panel.
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void addFiles(e.dataTransfer.files);
      }}
    >
      {/* A strip of the teal cloth with a coral running stitch along its hem. */}
      <div aria-hidden className="relative h-2 shrink-0 bg-[var(--cloth-teal)] [background-image:var(--weave-teal)]">
        <span className="tw-stitch-x absolute inset-x-3 bottom-[2px] h-px" />
      </div>
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4">
        {showList ? (
          <button type="button" className="-ml-1.5 rounded-md p-1.5 text-muted hover:bg-ink/[0.05] hover:text-ink" onClick={() => setShowList(false)} aria-label="Back to the chat">
            <ArrowLeft className="h-4 w-4" />
          </button>
        ) : (
          <BrandMark size={20} className="shrink-0 rounded-[5px]" />
        )}
        {showList ? (
          <h2 className="flex-1 text-sm font-semibold">Your chats</h2>
        ) : dock && !transcript.length ? (
          <div className="min-w-0 flex-1 leading-tight">
            <h2 className="truncate text-sm font-semibold">{dock.title}</h2>
            {dock.subtitle && <p className="truncate text-[12px] text-muted">{dock.subtitle}</p>}
          </div>
        ) : (
          <ChatName key={`${chatId ?? "new"}:${shownTitle}`} name={shownTitle} editable={mode.kind === "server" && !!chatId} onRename={rename} />
        )}
        {mode.kind === "server" && !showList && (
          <button type="button" className="rounded-md p-1.5 text-muted hover:bg-ink/[0.05] hover:text-ink disabled:opacity-40" onClick={openList} disabled={busy} aria-label="Your chats" title="Your chats">
            <History className="h-4 w-4" />
          </button>
        )}
        <button type="button" className="rounded-md p-1.5 text-muted hover:bg-ink/[0.05] hover:text-ink disabled:opacity-40" onClick={newChat} disabled={busy || (!transcript.length && !showList)} aria-label="New chat" title="New chat">
          <Needle className="h-4 w-4" />
        </button>
        {!dock && (
          <button type="button" className="rounded-md p-1.5 text-muted hover:bg-ink/[0.05] hover:text-ink" onClick={() => setOpen(false)} aria-label="Close assistant">
            <X className="h-4 w-4" />
          </button>
        )}
      </header>

      {showList ? (
        <ChatList chats={chats} current={chatId} busy={busy} error={error} onPick={pick} onDelete={remove} onNew={newChat} />
      ) : (
      <>

      <div ref={listRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4" aria-live="polite">
        {transcript.length === 0 && dock && (
          <div className="space-y-3">
            {dock.intro && <p className="whitespace-pre-line rounded-lg bg-ground px-3 py-2.5 text-sm text-ink">{dock.intro}</p>}
            {!!dock.suggestions?.length && (
              <div className="flex flex-wrap gap-2">
                {dock.suggestions.map((s) => (
                  <button key={s} type="button" className="rounded-full border border-line px-3 py-1.5 text-left text-[13px] text-muted hover:border-accent hover:bg-accent-tint hover:text-accent" onClick={() => send(s)}>
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {transcript.length === 0 && !dock && (
          <div className="space-y-2">
            <p className="mb-3 text-sm text-muted">Ask about your business, or tell me what to change. I can see the page you’re on.{mode.kind === "server" && " Start a new chat for each topic — your earlier chats are under the clock icon."}</p>
            {SUGGESTIONS.map((s) => (
              <button key={s} type="button" className="block w-full rounded-md border border-line px-3 py-2 text-left text-[13px] text-muted hover:border-[color-mix(in_srgb,var(--ink)_22%,var(--line))] hover:text-ink" onClick={() => send(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        {transcript.map((m) => (
          <ChatBubble key={m.id} item={m} busy={busy} onAction={(a) => act(m, a)} settingsHref={mode.kind === "server" ? `${basePath}/settings` : undefined} sitePreviewFor={mode.kind === "server" && m.id === lastSitePreview ? mode.businessId : undefined} />
        ))}
        {offerFresh && !busy && <LongChatNotice busy={busy} onFresh={freshChat} onKeep={keepLong} />}
        {busy && (
          <div role="status" className="flex items-center gap-2 text-[13px] text-muted">
            <span aria-hidden className="flex gap-1">
              {[0, 150, 300].map((d) => (
                <span key={d} className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" style={{ animationDelay: `${d}ms` }} />
              ))}
            </span>
            Working on it…
          </div>
        )}
        {error && retry ? (
          <AssistantPaused text={error} busy={busy} onSendAgain={sendAgain} />
        ) : (
          error && <p className="rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800" role="alert">{error}</p>
        )}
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
      {(voice.listening || voice.problem) && (
        <p className={`flex items-center gap-2 border-t border-line px-3 pt-2.5 text-[13px] ${voice.problem ? "text-red-700" : "text-muted"}`} role="status">
          {voice.listening && <span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-red-600" />}
          {voice.problem ?? "Listening… Tap the square to stop, or send when you’re done."}
        </p>
      )}
      <form
        className="flex items-end gap-2 border-t border-line p-3"
        onSubmit={(e) => {
          e.preventDefault();
          voice.stop();
          send(draft);
        }}
      >
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { if (e.target.files) void addFiles(e.target.files); e.target.value = ""; }} />
        <button type="button" className="h-[38px] w-[38px] shrink-0 rounded-md p-0 text-muted hover:bg-ink/[0.05] hover:text-ink disabled:opacity-40" onClick={() => fileRef.current?.click()} disabled={busy || images.length >= 8} aria-label="Attach an image" title="Attach a design or screenshot">
          <ImagePlus className="mx-auto h-4 w-4" />
        </button>
        <textarea
          ref={boxRef}
          className="input max-h-60 min-h-[38px] resize-none overflow-y-auto leading-snug"
          rows={1}
          placeholder="Ask or tell me what to change…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              voice.stop();
              send(draft);
            }
          }}
          aria-label="Message"
          maxLength={20_000}
        />
        <button
          type="button"
          className={`h-[38px] w-[38px] shrink-0 rounded-md p-0 disabled:opacity-40 ${voice.listening ? "bg-red-50 text-red-700 hover:bg-red-100" : "text-muted hover:bg-ink/[0.05] hover:text-ink"}`}
          onClick={() => (voice.listening ? voice.stop() : voice.start(draft))}
          disabled={busy && !voice.listening}
          aria-label={voice.listening ? "Stop listening" : "Talk instead of typing"}
          aria-pressed={voice.listening}
          title={voice.listening ? "Stop listening" : "Talk instead of typing"}
        >
          {voice.listening ? <Square className="mx-auto h-3.5 w-3.5" fill="currentColor" /> : <Mic className="mx-auto h-4 w-4" />}
        </button>
        <button className="btn-primary h-[38px] w-[38px] shrink-0 p-0" disabled={busy || (!draft.trim() && !images.length)} aria-label="Send">
          <ArrowUp className="h-4 w-4" />
        </button>
      </form>
      </>
      )}
    </aside>
  );
  return dock ? createPortal(panel, dock.el) : panel;
}

/** The open chat's name; click to rename it. */
function ChatName({ name, editable, onRename }: { name: string; editable: boolean; onRename: (name: string) => void }) {
  const [editing, setEditing] = useState(false);
  if (editing)
    return (
      <input
        autoFocus
        defaultValue={name}
        maxLength={80}
        aria-label="Chat name"
        className="input h-8 min-w-0 flex-1 py-1 text-sm"
        onBlur={(e) => {
          setEditing(false);
          if (e.currentTarget.value.trim() && e.currentTarget.value.trim() !== name) onRename(e.currentTarget.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            e.currentTarget.value = name;
            e.currentTarget.blur();
          }
        }}
      />
    );
  return editable ? (
    <button type="button" className="min-w-0 flex-1 truncate rounded-md px-1 py-0.5 text-left text-sm font-semibold hover:bg-ink/[0.04]" onClick={() => setEditing(true)} title="Rename this chat">
      {name}
    </button>
  ) : (
    <h2 className="min-w-0 flex-1 truncate px-1 text-sm font-semibold">{name}</h2>
  );
}

const when = (iso: string) => {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days < 1 && new Date().toDateString() === d.toDateString()) return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: "short" });
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

/** The owner's chats, newest first: open one, delete one (asks first), or start a new one. */
function ChatList({ chats, current, busy, error, onPick, onDelete, onNew }: { chats: ChatSummary[] | null; current: string | null; busy: boolean; error: string | null; onPick: (id: string) => void; onDelete: (id: string) => void; onNew: () => void }) {
  const [asking, setAsking] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const shown = (chats ?? []).filter((c) => c.title.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex gap-2 border-b border-line p-3">
        <input className="input h-9 flex-1 py-1 text-sm" placeholder="Search chats" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search chats" />
        <button type="button" className="btn-primary h-9 px-3 text-[13px]" onClick={onNew} disabled={busy}>
          <Needle className="h-3.5 w-3.5" /> New chat
        </button>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto p-2" aria-label="Your chats">
        {chats === null && <li className="px-2 py-3 text-[13px] text-faint" role="status">Loading…</li>}
        {chats && !shown.length && <li className="px-2 py-3 text-[13px] text-muted">{q ? "No chats match." : "No chats yet."}</li>}
        {shown.map((c) => (
          <li key={c.id} className={`group flex items-center gap-1 rounded-md ${c.id === current ? "bg-accent-tint" : "hover:bg-ink/[0.04]"}`}>
            <button type="button" className="min-w-0 flex-1 px-2.5 py-2 text-left" onClick={() => onPick(c.id)} disabled={busy} aria-current={c.id === current || undefined}>
              <span className="block truncate text-sm text-ink">{c.title}</span>
              <span className="num block text-xs text-faint">{when(c.updatedAt)}</span>
            </button>
            {asking === c.id ? (
              <span className="flex shrink-0 gap-1 pr-1.5">
                <button type="button" className="rounded-md bg-bad px-2 py-1 text-xs font-medium text-white" onClick={() => onDelete(c.id)} disabled={busy}>Delete</button>
                <button type="button" className="rounded-md px-2 py-1 text-xs text-muted hover:text-ink" onClick={() => setAsking(null)}>Keep</button>
              </span>
            ) : (
              <button type="button" className="mr-1 shrink-0 rounded-md p-1.5 text-faint opacity-0 hover:bg-ink/[0.05] hover:text-ink focus:opacity-100 group-hover:opacity-100" onClick={() => setAsking(c.id)} aria-label={`Delete “${c.title}”`}>
                <Scissors className="h-3.5 w-3.5" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="m-3 rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-800" role="alert">{error}</p>}
    </div>
  );
}

const RESOLVED_LABEL: Record<NonNullable<ChatItem["resolved"]>, string> = {
  kept: "Kept",
  undone: "Undone",
  confirmed: "Done",
  cancelled: "Cancelled",
  failed: "Didn’t work",
};

/** The assistant couldn't answer: a calm note in the app's own look, with the message kept to send again. */
function AssistantPaused({ text, busy, onSendAgain }: { text: string; busy: boolean; onSendAgain: () => void }) {
  return (
    <div className="rounded-lg border border-line bg-card p-3 text-sm" role="status" data-role="assistant-paused">
      <p className="mb-1 flex items-center gap-1.5 text-[13px] font-semibold"><Needle className="h-3.5 w-3.5 text-thread" aria-hidden />The assistant couldn’t answer</p>
      <p className="mb-3 text-[13px] text-muted">{text}</p>
      <button type="button" className="btn-primary px-3 py-1 text-[13px]" disabled={busy} onClick={onSendAgain}>Send again</button>
    </div>
  );
}

const KEPT_LONG_KEY = "tw:long-chats-kept";
function readKeptLong(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEPT_LONG_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** The chat has grown long: offer a fresh chat that starts with short notes of this one. */
function LongChatNotice({ busy, onFresh, onKeep }: { busy: boolean; onFresh: () => void; onKeep: () => void }) {
  return (
    <div className="rounded-lg border border-line bg-card p-3 text-sm" role="status" data-role="long-chat">
      <p className="mb-1 flex items-center gap-1.5 text-[13px] font-semibold"><Needle className="h-3.5 w-3.5 text-thread" aria-hidden />This chat is getting long</p>
      <p className="mb-3 text-[13px] text-muted">Each new message here costs more, and older details can get mixed up. A fresh chat starts with short notes of this one, so nothing important is lost.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary px-3 py-1 text-[13px]" disabled={busy} onClick={onFresh}>Start a fresh chat</button>
        <button type="button" className="btn-ghost px-3 py-1 text-[13px]" disabled={busy} onClick={onKeep}>Keep going here</button>
      </div>
    </div>
  );
}

/** The shop's AI credit is used up: how much, and what happens next. */
function AllowanceCard({ used, total, settingsHref }: { used: number; total: number; settingsHref?: string }) {
  const share = Math.min(100, Math.round((used / (total || 1)) * 100));
  return (
    <div className="rounded-lg border border-line bg-card p-3 text-sm" data-role="allowance-used">
      <div className="mb-1.5 flex items-baseline justify-between text-[13px]">
        <span className="font-semibold">AI credit</span>
        <span className="text-muted"><span className="num">${used.toFixed(2)}</span> of <span className="num">${total.toFixed(2)}</span> used</span>
      </div>
      <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="AI credit used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={share}>
        <div className="h-full rounded-full bg-bad" style={{ width: `${share}%` }} />
      </div>
      {settingsHref && <a href={settingsHref} className="btn-primary inline-block px-3 py-1 text-[13px]">Add AI credit</a>}
    </div>
  );
}

function ChatBubble({ item: m, busy, onAction, settingsHref, sitePreviewFor }: { item: ChatItem; busy: boolean; onAction: (a: "keep" | "undo" | "confirm" | "cancel") => void; settingsHref?: string; /** The business whose website preview to show under this reply (the latest reply that left changes waiting). */ sitePreviewFor?: string }) {
  if (m.role === "owner") {
    return <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-lg bg-accent-tint px-3 py-2 text-sm text-ink">{m.text}</p>;
  }
  const r = m.response;
  return (
    <div className="space-y-2">
      <Markdown text={m.text} data-role="assistant-text" className="text-sm leading-relaxed" />
      {r?.allowanceUsed && r.allowance && <AllowanceCard used={r.allowance.used} total={r.allowance.total} settingsHref={settingsHref} />}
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
      {sitePreviewFor && <SitePreviewCard businessId={sitePreviewFor} />}
      {r?.confirm && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
          <p className="mb-1 flex items-center gap-1.5 text-[13px] font-semibold text-amber-900"><span aria-hidden className="h-1.5 w-1.5 rounded-[2px] bg-warn" />Needs your OK</p>
          <ul className="mb-3 list-disc space-y-0.5 pl-5 text-[13px]">
            {r.confirm.items.map((i, k) => <li key={k} className="whitespace-pre-line">{i}</li>)}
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

function Resolved({ value }: { value: NonNullable<ChatItem["resolved"]> }) {
  // Kept or done: sewn in, with the coral stitched tick.
  const sewn = value === "kept" || value === "confirmed";
  return (
    <p className="flex items-center gap-1.5 text-xs font-medium text-muted">
      {sewn ? <StitchedTick className="h-3.5 w-3.5 text-thread" /> : <Check className="h-3.5 w-3.5" />} {RESOLVED_LABEL[value]}
    </p>
  );
}

/**
 * Scales an image down (JPEG) so a few fit in one message: one image, longest side 1280px, or for
 * a long page design a few readable pieces from top to bottom (see imageTiles).
 */
async function shrinkImage(picked: File, maxTiles: number): Promise<(ChatImage & { url: string })[]> {
  try {
    const file = await toWebImage(picked);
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
    const out: (ChatImage & { url: string })[] = [];
    for (const t of imageTiles(bitmap.width, bitmap.height, maxTiles)) {
      const canvas = document.createElement("canvas");
      canvas.width = t.w;
      canvas.height = t.h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return [];
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, t.sx, t.sy, t.sw, t.sh, 0, 0, t.w, t.h);
      const url = canvas.toDataURL("image/jpeg", 0.82);
      out.push({ mediaType: "image/jpeg", data: url.slice(url.indexOf(",") + 1), url });
    }
    return out;
  } catch {
    return [];
  }
}
