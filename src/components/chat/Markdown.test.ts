import { describe, expect, it } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { inline } from "./Markdown";

type El = ReactElement<{ href?: string; children?: ReactNode }>;
const links = (nodes: ReactNode[]): { href: string; text: string }[] =>
  nodes.flatMap((n) => {
    if (!isValidElement(n)) return [];
    const el = n as El;
    const kids = ([] as ReactNode[]).concat(el.props.children ?? []);
    const text = kids.map((c) => (typeof c === "string" ? c : "")).join("");
    return el.type === "a" ? [{ href: el.props.href!, text: text || kids.flat().filter((c) => typeof c === "string").join("") }] : links(kids.flat());
  });

describe("links in assistant replies", () => {
  it("makes a markdown link clickable", () => {
    expect(links(inline("See [AMD: fender](https://www.autometaldirect.com/fender) today"))).toEqual([{ href: "https://www.autometaldirect.com/fender", text: "AMD: fender" }]);
  });

  it("keeps a link clickable inside bold", () => {
    const out = links(inline("- **[Painless: 21-circuit kit](https://www.painlessperformance.com/kit):** US$599"));
    expect(out.map((l) => l.href)).toEqual(["https://www.painlessperformance.com/kit"]);
  });

  it("makes a bare address clickable without the full stop after it", () => {
    const nodes = inline("Order at https://www.classicindustries.com/p/123.");
    expect(links(nodes)).toEqual([{ href: "https://www.classicindustries.com/p/123", text: "https://www.classicindustries.com/p/123" }]);
    expect(nodes.at(-1)).toBe(".");
  });

  it("makes a plain web address clickable over https", () => {
    const nodes = inline("- Mancini Racing: manciniracing.com\n- Summit: www.summitracing.com/parts/abc.");
    expect(links(nodes)).toEqual([
      { href: "https://manciniracing.com", text: "manciniracing.com" },
      { href: "https://www.summitracing.com/parts/abc", text: "www.summitracing.com/parts/abc" },
    ]);
  });

  it("links a plain address inside bold, but not inside another link's label", () => {
    expect(links(inline("**Griffin: griffinrad.com**")).map((l) => l.href)).toEqual(["https://griffinrad.com"]);
    expect(links(inline("[AMD: autometaldirect.com](https://www.autometaldirect.com/p)")).map((l) => l.href)).toEqual(["https://www.autometaldirect.com/p"]);
  });

  it("leaves email addresses, file names and other dotted words alone", () => {
    expect(links(inline("Write to sales@jegs.com about the order"))).toEqual([]);
    expect(links(inline("Open notes.txt, run Node.js, version 1.2.3, e.g. a 5.7L"))).toEqual([]);
    expect(links(inline("example.community"))).toEqual([]);
  });
});
