import { describe, expect, it } from "vitest";
import { siteTextError, wordsOutsideSiteText } from "./siteText";

describe("website words the owner can edit", () => {
  it("finds headings and paragraphs written straight into the code", () => {
    const src = `export default function P() { return <main><h2 className="x">Farming at Gilbert Plains</h2><p>We look for reliable people.</p></main>; }`;
    expect(wordsOutsideSiteText(src)).toEqual(["Farming at Gilbert Plains", "We look for reliable people."]);
    expect(siteTextError(src)).toMatch(/SiteText id=/);
  });

  it("accepts words inside SiteText, data rendered in SiteText, and bare symbols", () => {
    const src = `import { SiteText } from "@one/kit";
const YEAR = [["Spring", "Seeding"]];
export default function P() {
  return <main>
    <h2><SiteText id="year_title">How the year runs</SiteText></h2>
    {YEAR.map(([s, t], i) => <p key={s}><SiteText id={\`season_\${i}\`}>{t}</SiteText> · 2026</p>)}
    <style>{".x{color:red}"}</style>
  </main>;
}`;
    expect(wordsOutsideSiteText(src)).toEqual([]);
    expect(siteTextError(src)).toBeNull();
  });
});
