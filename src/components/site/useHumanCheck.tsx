"use client";

import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from "react";

/**
 * Cloudflare Turnstile in the browser, shared by every public form (website contact form, custom
 * website sections, booking page, staff text sign-up). The page wraps itself in
 * <HumanCheckProvider siteKey={await humanCheckSiteKey()}>; without it (the owner's editor and
 * previews) or without a key the hook does nothing and forms send as before.
 *
 * Invisible for most visitors: the check runs while they fill in the form and when they press
 * send, and a small box appears only if Cloudflare wants them to tick it. The script loads on the
 * first touch of the form (or `warm()`), so pages that are only read never load it.
 */

type Turnstile = {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  execute(id: string): void;
  reset(id: string): void;
  remove(id: string): void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const SiteKey = createContext<string | null>(null);

/** Turns the check on for the forms inside (the key comes from the server, per address). */
export function HumanCheckProvider({ siteKey, children }: { siteKey: string | null; children: ReactNode }) {
  return <SiteKey.Provider value={siteKey}>{children}</SiteKey.Provider>;
}

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
/** How long a visitor gets to finish a challenge, if they're shown one. */
const WAIT_MS = 120_000;

let loading: Promise<Turnstile | null> | null = null;
function loadTurnstile(): Promise<Turnstile | null> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => resolve(window.turnstile ?? null);
    s.onerror = () => {
      loading = null; // try again on the next send
      resolve(null);
    };
    document.head.appendChild(s);
  });
  return loading;
}

export type HumanCheck = {
  /** Where a challenge box may show; null when the check is off. */
  slot: ReactNode;
  /** Starts loading the check (call on the first focus of the form). */
  warm: () => void;
  /** Runs the check and resolves the one-time token to send ("" when off or it couldn't load). */
  token: () => Promise<string>;
  on: boolean;
};

/** `off`: never run here (e.g. a preview). */
export function useHumanCheck(action: "contact" | "booking" | "staff_signup", opts: { off?: boolean } = {}): HumanCheck {
  const siteKey = useContext(SiteKey);
  const on = !!siteKey && !opts.off;
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<{ api: Turnstile; id: string; el: HTMLElement } | null>(null);
  const pending = useRef<((t: string) => void) | null>(null);
  /** A token Cloudflare already gave (the check runs as soon as the widget is made), not yet sent. */
  const fresh = useRef<string | null>(null);
  const used = useRef(false);
  /** The last run ended in an error (network, blocked): the next send starts a new one. */
  const errored = useRef(false);

  const settle = (t: string) => {
    if (pending.current) {
      pending.current(t);
      pending.current = null;
    } else if (t) fresh.current = t;
  };

  const ready = useCallback(async () => {
    if (!on || !siteKey) return null;
    const api = await loadTurnstile();
    if (!api || !box.current) return null;
    if (widget.current?.el === box.current) return widget.current;
    // The form was shown again (a step back and forward): a fresh widget in the new box.
    if (widget.current) widget.current.api.remove(widget.current.id);
    used.current = false;
    errored.current = false;
    fresh.current = null;
    const el = box.current;
    const id = api.render(el, {
      sitekey: siteKey,
      action,
      appearance: "interaction-only",
      "refresh-expired": "auto",
      callback: (t: string) => settle(t),
      "error-callback": () => {
        if (pending.current) settle("");
        else errored.current = true;
        return true; // handled: no console noise
      },
      "expired-callback": () => {
        fresh.current = null;
      },
    });
    widget.current = { api, id, el };
    return widget.current;
  }, [on, siteKey, action]);

  useEffect(
    () => () => {
      if (widget.current) widget.current.api.remove(widget.current.id);
      widget.current = null;
    },
    [],
  );

  const warm = useCallback(() => {
    if (on) void ready();
  }, [on, ready]);

  const token = useCallback(async () => {
    if (!on) return "";
    const w = await ready();
    if (!w) return "";
    if (fresh.current) {
      const t = fresh.current;
      fresh.current = null;
      used.current = true;
      return t;
    }
    if (pending.current) settle(""); // a send still waiting is replaced by this one
    return new Promise<string>((resolve) => {
      const timer = setTimeout(() => settle(""), WAIT_MS);
      pending.current = (t) => {
        clearTimeout(timer);
        resolve(t);
      };
      // Tokens work once: after a send (or while Cloudflare is still deciding) ask for a new one.
      if (used.current || errored.current) w.api.reset(w.id);
      used.current = true;
      errored.current = false;
    });
  }, [on, ready]);

  return { slot: on ? <div ref={box} className="empty:hidden" /> : null, warm, token, on };
}
