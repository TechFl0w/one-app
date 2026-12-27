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

  it("leaves words with dots alone", () => {
    expect(links(inline("Search for painlessperformance.com"))).toEqual([]);
  });
});
