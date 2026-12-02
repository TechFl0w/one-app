import { describe, expect, it } from "vitest";
import { resolvePhotos, snapshotInput, tokenizePhotos } from "./siteSnapshot";
import { sanitizeSnapshot } from "./siteSanitize";

describe("website snapshots (static HTML for search engines)", () => {
  it("keeps the page's markup, text, classes and links", () => {
    const html = `<header class="sticky top-0"><nav><a href="#faq">FAQ</a><a href="tel:6045550100">Call</a></nav></header><section id="faq"><h2 class="text-[32px]">Questions</h2><details open><summary>Is our data safe?</summary><p style="color:#111">Yes.</p></details></section><form><input type="email" placeholder="you@company.com"><textarea rows="3"></textarea><button type="submit">Book</button></form><svg viewBox="0 0 24 24"><path d="M1 1h2"/></svg>`;
    const out = sanitizeSnapshot(html)!;
    for (const s of ['class="sticky top-0"', 'href="#faq"', 'href="tel:6045550100"', 'id="faq"', "<h2", "Is our data safe?", 'style="color:#111"', 'placeholder="you@company.com"', "<button", 'viewBox="0 0 24 24"', 'd="M1 1h2"']) expect(out).toContain(s);
  });

  it("drops anything that could run code or escape the snapshot", () => {
    const out = sanitizeSnapshot(`<p onclick="steal()">Hi</p><script>alert(1)</script><style>body{}</style><iframe src="https://x"></iframe><a href="javascript:alert(1)">x</a><img src="javascript:alert(1)"><img src="http://plain/x.jpg"><form action="https://evil"><button formaction="https://evil">Go</button></form></template><template shadowrootmode="open"><b>t</b></template><div style="background:url(javascript:alert(1))">bg</div><svg><script>1</script><a href="javascript:1">s</a></svg>`)!;
    expect(out).toContain("Hi");
    for (const bad of ["onclick", "<script", "alert(1)", "<style", "<iframe", "javascript:", "http://plain", "action=", "formaction", "<template", "shadowroot"]) expect(out).not.toContain(bad);
  });

  it("photos are saved by path and served with fresh links", () => {
    const signed = "https://store.example/object/sign/files/b1/site/a.jpg?token=abc";
    const saved = sanitizeSnapshot(tokenizePhotos(`<img src="${signed}" alt="Shop"><div style="background-image:url(${signed})"></div>`, { "b1/site/a.jpg": signed }))!;
    expect(saved).not.toContain("token=abc");
    expect(saved).toContain("/__photo/b1%2Fsite%2Fa.jpg");
    const served = resolvePhotos(saved, { "b1/site/a.jpg": "https://store.example/new?token=xyz&t=1" });
    expect(served).toContain('src="https://store.example/new?token=xyz&amp;t=1"');
    // A photo the page didn't sign (another business's path) shows nothing.
    expect(resolvePhotos(saved, {})).not.toContain("__photo");
  });

  it("is empty or too big → nothing is saved", () => {
    expect(sanitizeSnapshot("<script>x</script>")).toBeNull();
    expect(sanitizeSnapshot(`<p>${"a".repeat(500_000)}</p>`)).toBeNull();
  });

  it("a snapshot belongs to one version of the section", () => {
    const sec = { id: "sec_page", type: "custom" as const, component: "cmp_landing", fonts: ["Space Grotesk"] };
    const a = snapshotInput(sec, { compiled: "v1", css: "" });
    expect(snapshotInput(sec, { compiled: "v2", css: "" })).not.toBe(a);
    expect(snapshotInput({ ...sec, props: { dark: true } }, { compiled: "v1", css: "" })).not.toBe(a);
    expect(snapshotInput(sec, { compiled: "v1", css: "" })).toBe(a);
  });
});
