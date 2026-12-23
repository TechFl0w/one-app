import { describe, expect, it } from "vitest";
import { INTERACTION_CSS, sandboxSrcdoc, snapshotMarkup } from "./srcdoc";

describe("sandbox document", () => {
  it("locks the frame down: our scripts only, no network, no forms", () => {
    const html = sandboxSrcdoc("https://app.example");
    const csp = /content="([^"]+)"/.exec(html)![1];
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src https://app.example/sandbox/ 'unsafe-eval'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("form-action 'none'");
    expect(csp).toContain("img-src https://app.example data: blob: https://i.ytimg.com");
    expect(html).toMatch(/<script src="https:\/\/app\.example\/sandbox\/runtime\.js\?v=[a-z0-9]+"><\/script>/);
    // Screens hold records: no picture from just any address (it could carry data out).
    expect(csp).not.toMatch(/img-src[^;]* https:(;|\s|$)/);
  });

  it("websites may show photos from any https address", () => {
    const csp = /content="([^"]+)"/.exec(sandboxSrcdoc("https://app.example", undefined, undefined, false, {}))![1];
    expect(csp).toContain("img-src https://app.example data: blob: https:;");
  });
});

describe("clickable things in a frame", () => {
  it("shows the hand, a not-allowed cursor and a focus ring, under the screen's own classes", () => {
    for (const html of [sandboxSrcdoc("https://app.example"), sandboxSrcdoc("https://app.example", undefined, "", false, {}), snapshotMarkup("<p>x</p>", undefined, "")]) {
      expect(html).toContain(INTERACTION_CSS);
    }
    expect(INTERACTION_CSS).toMatch(/^@layer base \{/);
    expect(INTERACTION_CSS).toMatch(/:where\(button,[\s\S]*?\[data-clickable\]\) \{ cursor: pointer; \}/);
    expect(INTERACTION_CSS).toContain("cursor: not-allowed");
    expect(INTERACTION_CSS).toContain(":focus-visible");
    expect(INTERACTION_CSS).not.toContain("<");
  });
});
