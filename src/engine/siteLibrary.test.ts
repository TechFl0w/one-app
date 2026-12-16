import { describe, expect, it } from "vitest";
import { applyChangeSet, ChangeSetError, undoChangeSet } from "./changeSet";
import { salonBlueprint } from "./__tests__/fixtures";
import { defaultSite, siteCode } from "./site";
import { libraryEntries, partUsage, partsFor, sectionsShowingPart, siteStyleFonts, siteStyleVars } from "./siteLibrary";
import { snapshotInput } from "./siteSnapshot";
import { compileComponent, libraryImports } from "@/codegen/compile";
import type { Blueprint, Component, SiteSection } from "@/schema/blueprint";
import type { Operation } from "@/schema/changeSet";

const cs = (bp: Blueprint, ...ops: Operation[]) => ({ baseVersion: bp.version, source: "ai" as const, ops });

/** A component compiled for real, against the library parts given. */
function built(id: string, source: string, extra: Partial<Component> = {}, library: { name: string }[] = []): Component {
  const r = compileComponent(source, library);
  if (!r.ok) throw new Error(r.errors.join("\n"));
  return { id, label: id.slice(4), source, compiled: r.compiled, css: `.${id}{}`, ...(r.uses ? { uses: r.uses } : {}), ...extra };
}

const BUTTON = 'export default function BookButton({ children }: { children?: any }) { return <a href="#book" className="rounded-site-button bg-site-brand px-4 py-2 text-white">{children ?? "Book"}</a>; }';
const HEADER = 'import { BookButton } from "@site/library";\nexport default function Header() { return <nav className="bg-site-bg"><b>Harbour</b><BookButton /></nav>; }';
const PAGE = (word: string) => `import { Header, BookButton } from "@site/library";\nexport default function Page() { return <main><Header /><h1>${word}</h1><BookButton>Book now</BookButton></main>; }`;

/** A salon with a two-part library (a header that uses a button) and two pages built from it. */
function withLibrary() {
  const bp = salonBlueprint();
  const button = built("cmp_book_button", BUTTON, { library: { kind: "button", name: "BookButton", description: "The main booking button" } });
  const header = built("cmp_site_header", HEADER, { library: { kind: "header", name: "Header" } }, [{ name: "BookButton" }]);
  const lib = [{ name: "BookButton" }, { name: "Header" }];
  const home = built("cmp_home", PAGE("Welcome"), {}, lib);
  const fees = built("cmp_fees", PAGE("Fees"), {}, lib);
  const site = { ...defaultSite(bp), chrome: "none" as const, sections: [{ id: "sec_page", type: "custom" as const, component: "cmp_home" }] };
  const page = { id: "lp_fees", slug: "fees", title: "Fees", chrome: "none" as const, sections: [{ id: "sec_fees", type: "custom" as const, component: "cmp_fees" }] };
  const r = applyChangeSet(
    bp,
    cs(bp, { op: "putComponent", component: button }, { op: "putComponent", component: header }, { op: "putComponent", component: home }, { op: "putComponent", component: fees }, { op: "setSite", site: { ...site, pages: [page] } }),
  );
  return r.blueprint;
}

describe("website library: compiling", () => {
  it("lets website components import library parts and records which", () => {
    const r = compileComponent(PAGE("Hi"), [{ name: "Header" }, { name: "BookButton" }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.uses?.sort()).toEqual(["BookButton", "Header"]);
    expect(r.compiled).toContain('require("@site/library")');
    expect(libraryImports('import { Header as Top } from "@site/library";')).toEqual(["Header"]);
  });

  it("explains an empty library, unknown parts and wrong props", () => {
    const empty = compileComponent(PAGE("Hi"));
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.errors[0]).toMatch(/library is empty/);
    const unknown = compileComponent(PAGE("Hi"), [{ name: "Header" }]);
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.errors[0]).toMatch(/Not in the library: BookButton/);
    // Other modules stay closed.
    const other = compileComponent('import x from "lodash";\nexport default function A() { return <div /> }', [{ name: "Header" }]);
    expect(other.ok).toBe(false);
  });
});

describe("website library: the blueprint", () => {
  it("sends each page only its parts, with the parts' styles", () => {
    const bp = withLibrary();
    const code = siteCode(bp)["cmp_home"];
    expect(Object.keys(code.library ?? {}).sort()).toEqual(["BookButton", "Header"]);
    expect(code.css).toContain(".cmp_home{}");
    expect(code.css).toContain(".cmp_book_button{}");
    // A page without parts is sent exactly as before.
    const plain: Component = { id: "cmp_plain", label: "Plain", source: "x", compiled: "y", css: ".p{}" };
    const bp2 = applyChangeSet(bp, cs(bp, { op: "putComponent", component: plain })).blueprint;
    expect(siteCode(bp2, [{ id: "sec_x", type: "custom", component: "cmp_plain" }])).toEqual({ cmp_plain: { compiled: "y", css: ".p{}", label: "Plain" } });
  });

  it("follows parts that use other parts", () => {
    const bp = withLibrary();
    const header = bp.components!.find((c) => c.id === "cmp_site_header")!;
    expect(partsFor(bp, header).map((c) => c.id)).toEqual(["cmp_book_button"]);
    expect(libraryEntries(bp, "cmp_book_button")).toEqual([{ name: "Header" }]);
  });

  it("knows where each part shows", () => {
    const bp = withLibrary();
    const usage = partUsage(bp);
    expect(usage.BookButton.map((u) => u.page?.title ?? "Home")).toEqual(["Home", "Fees"]);
    expect(usage.Header).toHaveLength(2);
    expect(sectionsShowingPart(bp, "BookButton").map((s) => s.id)).toEqual(["sec_page", "sec_fees"]);
  });

  it("won't remove or rename a part that's in use, and undoes a part change everywhere", () => {
    const bp = withLibrary();
    expect(() => applyChangeSet(bp, cs(bp, { op: "removeComponent", componentId: "cmp_book_button" }))).toThrow(ChangeSetError);
    const button = bp.components!.find((c) => c.id === "cmp_book_button")!;
    expect(() => applyChangeSet(bp, cs(bp, { op: "putComponent", component: { ...button, library: { kind: "button", name: "CallButton" } } }))).toThrow(/isn't in the library/);
    const pill = built("cmp_book_button", BUTTON.replace("px-4", "px-6 rounded-full"), { library: button.library });
    const changed = applyChangeSet(bp, cs(bp, { op: "putComponent", component: pill }));
    expect(siteCode(changed.blueprint)["cmp_home"].library?.BookButton).toBe(pill.compiled);
    expect(siteCode(changed.blueprint, changed.blueprint.site!.pages![0].sections)["cmp_fees"].library?.BookButton).toBe(pill.compiled);
    const back = undoChangeSet(changed.blueprint, changed.inverse);
    expect(siteCode(back.blueprint)["cmp_home"].library?.BookButton).toBe(button.compiled);
  });

  it("refuses duplicate names, loops and library use in app screens", () => {
    const bp = withLibrary();
    const twin = built("cmp_twin", BUTTON, { library: { kind: "button", name: "BookButton" } });
    expect(() => applyChangeSet(bp, cs(bp, { op: "putComponent", component: twin }))).toThrow(/already called BookButton/);
    const button = bp.components!.find((c) => c.id === "cmp_book_button")!;
    expect(() => applyChangeSet(bp, cs(bp, { op: "putComponent", component: { ...button, uses: ["Header"] } }))).toThrow(/loop/);
    const screen = built("cmp_screen", PAGE("App"), {}, [{ name: "Header" }, { name: "BookButton" }]);
    const block = { id: "blk_screen", type: "custom" as const, x: 0, y: 0, w: 12, h: 6, options: { component: "cmp_screen" } };
    expect(() => applyChangeSet(bp, cs(bp, { op: "putComponent", component: screen }, { op: "addBlock", pageId: "pg_today", block }))).toThrow(/only website components/);
  });
});

describe("website library: search copies", () => {
  const section = { id: "sec_page", type: "custom", component: "cmp_home" } as Extract<SiteSection, { type: "custom" }>;

  it("keeps old keys for sections without parts or style", () => {
    // The key a section had before the library existed: nothing is marked out of date by this change.
    const before = JSON.stringify(["v1", ".a{}", "cmp_home", null, null, null]);
    expect(snapshotInput(section, { compiled: "v1", css: ".a{}" })).toBe(before);
  });

  it("marks a section out of date when a part it shows or the style changes", () => {
    const a = snapshotInput(section, { compiled: "v1", css: "", library: { BookButton: "b1" } });
    expect(snapshotInput(section, { compiled: "v1", css: "", library: { BookButton: "b2" } })).not.toBe(a);
    expect(snapshotInput(section, { compiled: "v1", css: "", library: { BookButton: "b1" } }, { colors: { brand: "#2F6FD6" } })).not.toBe(a);
    expect(snapshotInput(section, { compiled: "v1", css: "", library: { BookButton: "b1" } })).toBe(a);
  });
});

describe("website style", () => {
  it("becomes CSS variables and font links", () => {
    const vars = siteStyleVars({ colors: { brand: "#2F6FD6", text: "#1C1917" }, headingFont: "Fraunces", radius: 10, buttons: "pill" });
    expect(vars).toContain("--site-brand: #2F6FD6;");
    expect(vars).toContain('--site-heading: "Fraunces"');
    expect(vars).toContain("--site-radius: 10px;");
    expect(vars).toContain("--site-button-radius: 9999px;");
    expect(vars).not.toContain("--site-dark");
    expect(siteStyleVars(undefined)).toBe("");
    expect(siteStyleFonts({ headingFont: "Fraunces", bodyFont: "Fraunces" })).toEqual(["Fraunces"]);
  });
});

describe("the assistant's setSite and the website style", () => {
  it("keeps the saved style when setSite leaves it out, and {} removes it", async () => {
    const { keepSiteStyle } = await import("@/agent/ownerTools");
    const base = salonBlueprint();
    const site = { ...defaultSite(base), style: { buttons: "pill" as const, radius: 12 } };
    const bp: Blueprint = { ...base, site };
    const { style: _s, ...without } = site;
    void _s;
    const [kept] = keepSiteStyle(bp, [{ op: "setSite", site: { ...without, title: "New" } }]);
    expect((kept as { site: { style?: unknown; title?: string } }).site).toMatchObject({ title: "New", style: { buttons: "pill", radius: 12 } });
    const [cleared] = keepSiteStyle(bp, [{ op: "setSite", site: { ...without, style: {} } }]);
    expect((cleared as { site: { style?: unknown } }).site.style).toBeUndefined();
    const [changed] = keepSiteStyle(bp, [{ op: "setSite", site: { ...without, style: { buttons: "square" } } }]);
    expect((changed as { site: { style?: unknown } }).site.style).toEqual({ buttons: "square" });
  });
});
