/**
 * Click feedback for every button in the app, without each screen doing it by hand.
 *
 * A click (or form submit) "arms" the button for a moment. Any request or copy that starts while it's
 * armed is tied to that button: it shows a spinner and can't be clicked again until the work ends,
 * then a tick when it worked or a red shake when it didn't. Links get the thin bar at the top instead.
 * The app (fetch, server actions, router) and the sandbox (kit calls) both feed this through `track`.
 *
 * The look is CSS on `data-fb` (globals.css and the sandbox's INTERACTION_CSS). A screen that shows
 * its own feedback can opt out with `data-no-feedback` on the button or any parent.
 */

export type Outcome = "ok" | "failed" | "rejected";

/** How long after a click a new request still counts as caused by it (covers confirm() and a quick await). */
export const ARM_MS = 400;
/** After a request ends, the button stays armed this long for the next step of a chain. */
const CHAIN_MS = 150;
/** Work longer than this (a streaming reply, a long poll) stops showing a spinner; the button frees up. */
const MAX_BUSY_MS = 20_000;
const DONE_MS = 1000;
const ERROR_MS = 1600;

/** The parts of an element this needs (so tests can pass plain objects). */
export interface FbElement {
  readonly isConnected: boolean;
  readonly tagName: string;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  closest(selector: string): FbElement | null;
}

export interface FeedbackHost {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(t: unknown): void;
  /** Gets the element ready to draw the spinner or tick over its label (its text colour, a positioned box). */
  prepare?(el: FbElement): void;
  /** Undoes `prepare` once the feedback is gone. */
  restore?(el: FbElement): void;
  /** Shown when something failed and the screen may not say so itself (network or server error). */
  toast?(message: string, tone: "ok" | "bad"): void;
  /** Turns the top-of-page bar on and off (link navigations). */
  navBar?(on: boolean): void;
}

const CLICKABLE = "button, [role=button], input[type=submit], input[type=button]";
const LINK = "a[href]";

interface Track {
  el: FbElement;
  link: boolean;
  inflight: number;
  failed: boolean;
  rejected: boolean;
  /** The result is showing (tick or shake); the next press starts afresh. */
  finished?: boolean;
  timer?: unknown;
  cap?: unknown;
}

export function createClickFeedback(host: FeedbackHost) {
  let armed: { el: FbElement; link: boolean; until: number } | null = null;
  const tracks = new Map<FbElement, Track>();
  let navCount = 0;

  function clearTimer(t: Track) {
    if (t.timer !== undefined) host.clearTimeout(t.timer);
    t.timer = undefined;
  }

  function setState(t: Track, state: "busy" | "done" | "error" | null) {
    if (t.link) return;
    const el = t.el;
    if (!state) {
      el.removeAttribute("data-fb");
      el.removeAttribute("aria-busy");
      host.restore?.(el);
      return;
    }
    if (el.getAttribute("data-fb") === null) host.prepare?.(el);
    el.setAttribute("data-fb", state);
    if (state === "busy") el.setAttribute("aria-busy", "true");
    else el.removeAttribute("aria-busy");
  }

  function nav(on: boolean) {
    navCount = Math.max(0, navCount + (on ? 1 : -1));
    host.navBar?.(navCount > 0);
  }

  /** Called on every click and submit (capture phase), with the element the user pressed. */
  function arm(target: FbElement | null) {
    if (!target) return;
    const el = target.closest(`${CLICKABLE}, ${LINK}`);
    if (!el || el.closest("[data-no-feedback]")) return;
    if (el.getAttribute("disabled") !== null || el.getAttribute("aria-disabled") === "true") return;
    const link = el.tagName === "A";
    if (link && (el.getAttribute("target") === "_blank" || el.getAttribute("download") !== null || (el.getAttribute("href") ?? "").startsWith("#"))) return;
    armed = { el, link, until: host.now() + ARM_MS };
  }

  /** The element a request starting now belongs to, if any. */
  function current(): { el: FbElement; link: boolean } | null {
    if (!armed) return null;
    if (host.now() > armed.until || !armed.el.isConnected) {
      armed = null;
      return null;
    }
    return armed;
  }

  function finish(t: Track) {
    if (t.cap !== undefined) host.clearTimeout(t.cap);
    t.cap = undefined;
    if (t.link) {
      nav(false);
      tracks.delete(t.el);
      return;
    }
    if (!t.el.isConnected) {
      tracks.delete(t.el);
      return;
    }
    t.finished = true;
    const bad = t.failed || t.rejected;
    setState(t, bad ? "error" : "done");
    if (t.failed) host.toast?.("That didn’t go through. Check your connection and try again.", "bad");
    clearTimer(t);
    t.timer = host.setTimeout(() => {
      setState(t, null);
      tracks.delete(t.el);
    }, bad ? ERROR_MS : DONE_MS);
  }

  /**
   * Ties a piece of work that is starting now to the button that was just pressed, if one was.
   * `judge` turns the result into an outcome: "failed" (network/server error, also toasted),
   * "rejected" (the server said no; the screen shows why) or "ok".
   */
  function track<T>(work: Promise<T>, judge: (r: T) => Outcome | Promise<Outcome> = () => "ok"): Promise<T> {
    const who = current();
    if (!who) return work;
    let t = tracks.get(who.el);
    if (!t || t.finished || t.link !== who.link) {
      if (t) clearTimer(t);
      t = { el: who.el, link: who.link, inflight: 0, failed: false, rejected: false };
      tracks.set(who.el, t);
    }
    const tr = t;
    clearTimer(tr);
    if (tr.cap === undefined) {
      if (tr.link) nav(true);
      else setState(tr, "busy");
      tr.cap = host.setTimeout(() => {
        // Long-running work: stop spinning, let the button be pressed again, forget the outcome.
        tr.inflight = 0;
        if (tr.link) nav(false);
        else setState(tr, null);
        tracks.delete(tr.el);
      }, MAX_BUSY_MS);
    }
    tr.inflight += 1;

    const settle = (o: Outcome) => {
      if (tracks.get(tr.el) !== tr) return; // capped or replaced
      if (o === "failed") tr.failed = true;
      if (o === "rejected") tr.rejected = true;
      tr.inflight -= 1;
      if (tr.inflight > 0) return;
      // Let a follow-up request (save, then reload the list) join before showing the result.
      armed = { el: tr.el, link: tr.link, until: host.now() + CHAIN_MS };
      tr.timer = host.setTimeout(() => {
        if (tr.inflight === 0) finish(tr);
      }, CHAIN_MS);
    };

    work.then(
      (r) => {
        Promise.resolve()
          .then(() => judge(r))
          .then(settle, () => settle("ok"));
      },
      (e: unknown) => settle(isAbort(e) ? "ok" : "failed"),
    );
    return work;
  }

  /** The page is about to leave (a full-page link, a form posted to a URL, location.href = …). */
  function leaving() {
    const who = current();
    if (!who) return;
    armed = null;
    if (who.link) {
      // A download keeps the page here, so the bar can't wait for the next page forever.
      nav(true);
      host.setTimeout(() => nav(false), 6000);
    } else {
      const t: Track = { el: who.el, link: false, inflight: 1, failed: false, rejected: false };
      tracks.set(who.el, t);
      setState(t, "busy");
      t.cap = host.setTimeout(() => {
        setState(t, null);
        tracks.delete(t.el);
      }, MAX_BUSY_MS);
    }
  }

  /** A Copy button: tick on success (with a "Copied" toast), red on failure. */
  function copied(ok: boolean) {
    const who = current();
    if (ok) host.toast?.("Copied", "ok");
    else host.toast?.("Couldn’t copy. Select the text and copy it yourself.", "bad");
    if (!who || who.link) return;
    const prev = tracks.get(who.el);
    if (prev && !prev.finished) return; // part of running work: its own result shows
    if (prev) clearTimer(prev);
    const t: Track = { el: who.el, link: false, inflight: 0, failed: false, rejected: false, finished: true };
    tracks.set(who.el, t);
    setState(t, ok ? "done" : "error");
    t.timer = host.setTimeout(() => {
      setState(t, null);
      tracks.delete(t.el);
    }, ok ? DONE_MS : ERROR_MS);
  }

  return { arm, track, leaving, copied, isArmed: () => current() !== null };
}

function isAbort(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { name?: string }).name === "AbortError";
}

/**
 * Reads a server action's answer (the RSC "flight" rows) for a result the screen treats as a no:
 * `{ ok: false }` or a non-empty `error`. Anything it can't read counts as fine.
 */
export function actionRejected(flight: string): boolean {
  const rows = new Map<string, string>();
  for (const line of flight.split("\n")) {
    const i = line.indexOf(":");
    if (i > 0 && /^[0-9a-f]+$/.test(line.slice(0, i))) rows.set(line.slice(0, i), line.slice(i + 1));
  }
  const parse = (s: string | undefined): unknown => {
    if (!s) return undefined;
    try {
      return JSON.parse(s);
    } catch {
      return undefined;
    }
  };
  const root = parse(rows.get("0")) as { a?: unknown } | undefined;
  let a = root?.a;
  if (typeof a === "string" && a.startsWith("$@")) a = parse(rows.get(a.slice(2)));
  if (!a || typeof a !== "object") return false;
  const r = a as { ok?: unknown; error?: unknown };
  return r.ok === false || (typeof r.error === "string" && r.error.trim() !== "");
}

/** What the owner reads when a screen's save was refused and the screen didn't say so itself. */
export function unsavedMessage(error: string): string {
  const why = error.replace(/^[a-z_]+:\s*/, "").trim().replace(/\.$/, "");
  return why ? `That didn’t save: ${why}.` : "That didn’t save. Try again.";
}
