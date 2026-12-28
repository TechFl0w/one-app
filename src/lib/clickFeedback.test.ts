import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { clickFeedbackCss } from "./clickFeedbackCss";
import { actionRejected, createClickFeedback, unsavedMessage, type FbElement, type FeedbackHost } from "./clickFeedback";

function el(tag = "BUTTON", attrs: Record<string, string> = {}, parent?: FbElement): FbElement & { attrs: Record<string, string>; connected: boolean } {
  const e = {
    tagName: tag,
    attrs: { ...attrs },
    connected: true,
    get isConnected() { return this.connected; },
    getAttribute(n: string) { return n in this.attrs ? this.attrs[n] : null; },
    setAttribute(n: string, v: string) { this.attrs[n] = v; },
    removeAttribute(n: string) { delete this.attrs[n]; },
    closest(sel: string): FbElement | null {
      if (sel === "[data-no-feedback]") return "data-no-feedback" in this.attrs ? this : parent?.closest(sel) ?? null;
      return this;
    },
  };
  return e;
}

function fakeHost() {
  let t = 0;
  let id = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const toasts: string[] = [];
  const bar: boolean[] = [];
  const host: FeedbackHost = {
    now: () => t,
    setTimeout: (fn, ms) => { timers.set(++id, { at: t + ms, fn }); return id; },
    clearTimeout: (k) => void timers.delete(k as number),
    toast: (m) => void toasts.push(m),
    navBar: (on) => void bar.push(on),
  };
  const advance = async (ms: number) => {
    const end = t + ms;
    for (;;) {
      await new Promise((r) => setTimeout(r, 0));
      const next = [...timers.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      t = next[1].at;
      timers.delete(next[0]);
      next[1].fn();
    }
    t = end;
    await new Promise((r) => setTimeout(r, 0));
  };
  return { host, advance, toasts, bar };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe("click feedback", () => {
  it("spins while the work runs, then ticks and clears", async () => {
    const { host, advance } = fakeHost();
    const fb = createClickFeedback(host);
    const b = el();
    fb.arm(b);
    const d = deferred<string>();
    fb.track(d.promise);
    expect(b.attrs["data-fb"]).toBe("busy");
    expect(b.attrs["aria-busy"]).toBe("true");
    d.resolve("x");
    await advance(200);
    expect(b.attrs["data-fb"]).toBe("done");
    expect(b.attrs["aria-busy"]).toBeUndefined();
    await advance(1100);
    expect(b.attrs["data-fb"]).toBeUndefined();
  });

  it("ignores work that starts long after the click", async () => {
    const { host, advance } = fakeHost();
    const fb = createClickFeedback(host);
    const b = el();
    fb.arm(b);
    await advance(1000);
    fb.track(Promise.resolve(1));
    expect(b.attrs["data-fb"]).toBeUndefined();
  });

  it("shows a failure and toasts it", async () => {
    const { host, advance, toasts } = fakeHost();
    const fb = createClickFeedback(host);
    const b = el();
    fb.arm(b);
    fb.track(Promise.reject(new TypeError("network"))).catch(() => {});
    await advance(200);
    expect(b.attrs["data-fb"]).toBe("error");
    expect(toasts).toHaveLength(1);
  });

  it("shows a no from the server without a toast (the screen says why)", async () => {
    const { host, advance, toasts } = fakeHost();
    const fb = createClickFeedback(host);
    const b = el();
    fb.arm(b);
    fb.track(Promise.resolve("r"), () => "rejected");
    await advance(200);
    expect(b.attrs["data-fb"]).toBe("error");
    expect(toasts).toHaveLength(0);
  });

  it("waits for a follow-up request before showing the result", async () => {
    const { host, advance } = fakeHost();
    const fb = createClickFeedback(host);
    const b = el();
    fb.arm(b);
    const first = deferred<number>();
    fb.track(first.promise);
    first.resolve(1);
    await advance(10);
    const second = deferred<number>();
    fb.track(second.promise);
    await advance(300);
    expect(b.attrs["data-fb"]).toBe("busy");
    second.resolve(2);
    await advance(200);
    expect(b.attrs["data-fb"]).toBe("done");
  });

  it("skips disabled buttons and opted-out areas", () => {
    const { host } = fakeHost();
    const fb = createClickFeedback(host);
    fb.arm(el("BUTTON", { disabled: "" }));
    expect(fb.isArmed()).toBe(false);
    fb.arm(el("BUTTON", {}, el("DIV", { "data-no-feedback": "" })));
    expect(fb.isArmed()).toBe(false);
  });

  it("uses the top bar for links, not the link itself", async () => {
    const { host, advance, bar } = fakeHost();
    const fb = createClickFeedback(host);
    const a = el("A", { href: "/b/1/settings" });
    fb.arm(a);
    const d = deferred<number>();
    fb.track(d.promise);
    expect(bar.at(-1)).toBe(true);
    expect(a.attrs["data-fb"]).toBeUndefined();
    d.resolve(1);
    await advance(200);
    expect(bar.at(-1)).toBe(false);
  });

  it("stops spinning after a long stream so the button frees up", async () => {
    const { host, advance } = fakeHost();
    const fb = createClickFeedback(host);
    const b = el();
    fb.arm(b);
    fb.track(new Promise(() => {}));
    await advance(21_000);
    expect(b.attrs["data-fb"]).toBeUndefined();
  });

  it("confirms a copy", async () => {
    const { host, advance, toasts } = fakeHost();
    const fb = createClickFeedback(host);
    const b = el();
    fb.arm(b);
    fb.copied(true);
    expect(b.attrs["data-fb"]).toBe("done");
    expect(toasts).toEqual(["Copied"]);
    await advance(1100);
    expect(b.attrs["data-fb"]).toBeUndefined();
  });
});

describe("actionRejected", () => {
  it("reads an inline result", () => {
    expect(actionRejected('0:{"a":{"ok":false,"message":"No"},"f":"","b":"x"}\n')).toBe(true);
    expect(actionRejected('0:{"a":{"ok":true},"f":"","b":"x"}\n')).toBe(false);
  });
  it("follows a reference row", () => {
    expect(actionRejected('0:{"a":"$@1","f":"","b":"x"}\n1:{"error":"Name is required"}\n')).toBe(true);
    expect(actionRejected('0:{"a":"$@1","f":"","b":"x"}\n1:null\n')).toBe(false);
  });
  it("treats anything unreadable as fine", () => {
    expect(actionRejected("garbage")).toBe(false);
    expect(actionRejected('0:{"a":{"error":""}}')).toBe(false);
  });
});

describe("click feedback styles", () => {
  it("globals.css carries the same rules as the sandbox", () => {
    const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
    for (const line of clickFeedbackCss("var(--bad)").trim().split("\n")) expect(css).toContain(line);
  });
});

describe("a refused save the screen didn't handle", () => {
  it("says it didn't save, and why, without the error code", () => {
    expect(unsavedMessage("invalid: Until must be on or after the start")).toBe("That didn’t save: Until must be on or after the start.");
    expect(unsavedMessage("Changing a price or amount needs confirmation.")).toBe("That didn’t save: Changing a price or amount needs confirmation.");
    expect(unsavedMessage("")).toBe("That didn’t save. Try again.");
  });
});
