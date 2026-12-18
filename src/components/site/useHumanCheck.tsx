"use client";

import { useCallback, useEffect, useRef, type ReactNode } from "react";

/**
 * Cloudflare Turnstile in the browser, shared by every public form (website contact form, custom
 * website sections, booking page). Invisible for most visitors: the check runs when they press
 * send, and a small box appears only if Cloudflare wants them to tick it. Without a site key
 * (NEXT_PUBLIC_TURNSTILE_SITE_KEY) it does nothing and forms send as before.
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

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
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

/**
 * `slot` goes where a challenge box may show (inside the form, or fixed on the page); `token()`
 * runs the check when the visitor sends and resolves the one-time token to send along ("" when
 * the check is off or couldn't load — the server decides what that means).
 */
export function useHumanCheck(
  action: "contact" | "booking",
  /** off: no check (the owner's editor). lazy: load only on the first send (a page can hold many custom sections). */
  opts: { off?: boolean; lazy?: boolean } = {},
): { slot: ReactNode; token: () => Promise<string> } {
  const on = !!SITE_KEY && !opts.off;
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<{ api: Turnstile; id: string; el: HTMLElement } | null>(null);
  const pending = useRef<((t: string) => void) | null>(null);
  const used = useRef(false);

  const settle = (t: string) => {
    pending.current?.(t);
    pending.current = null;
  };

  const ready = useCallback(async () => {
    const api = await loadTurnstile();
    if (!api || !box.current) return null;
    if (widget.current?.el === box.current) return widget.current;
    // The box was shown again (a step back and forward): a fresh widget in the new box.
    if (widget.current) widget.current.api.remove(widget.current.id);
    used.current = false;
    const el = box.current;
    const id = api.render(box.current, {
      sitekey: SITE_KEY,
      action,
      execution: "execute",
      appearance: "interaction-only",
      callback: (t: string) => settle(t),
      "error-callback": () => {
        settle("");
        return true; // handled: no console noise
      },
      "expired-callback": () => {
        used.current = true; // the next send gets a fresh token
      },
    });
    widget.current = { api, id, el };
    return widget.current;
  }, [action]);

  useEffect(() => {
    if (!on) return;
    // Load early, so pressing send doesn't wait for the script.
    if (!opts.lazy) void ready();
    return () => {
      if (widget.current) widget.current.api.remove(widget.current.id);
      widget.current = null;
    };
  }, [on, ready, opts.lazy]);

  const token = useCallback(async () => {
    if (!on) return "";
    const w = await ready();
    if (!w) return "";
    settle(""); // a send still waiting is replaced by this one
    return new Promise<string>((resolve) => {
      const timer = setTimeout(() => settle(""), WAIT_MS);
      pending.current = (t) => {
        clearTimeout(timer);
        resolve(t);
      };
      if (used.current) w.api.reset(w.id); // tokens work once
      used.current = true;
      w.api.execute(w.id);
    });
  }, [on, ready]);

  return { slot: on ? <div ref={box} className="empty:hidden" /> : null, token };
}
