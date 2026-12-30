import ts from "typescript";

/**
 * Words a visitor reads that are written straight into a website component's code, outside
 * <SiteText>. The owner can't change those in the editor (website builder plan, part 2), so a
 * website section must put them in <SiteText id="…">. Returns up to `max` of them, shortened.
 */
export function wordsOutsideSiteText(source: string, max = 4): string[] {
  const file = ts.createSourceFile("c.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const insideSiteText = (n: ts.Node): boolean => {
    for (let p: ts.Node | undefined = n.parent; p; p = p.parent) {
      if (ts.isJsxElement(p) && p.openingElement.tagName.getText(file) === "SiteText") return true;
      // Words in <style> or <script> aren't read by visitors; an <svg>'s labels are drawn.
      if (ts.isJsxElement(p) && /^(style|script)$/.test(p.openingElement.tagName.getText(file))) return true;
    }
    return false;
  };
  const visit = (n: ts.Node) => {
    if (found.length >= max) return;
    if (ts.isJsxText(n)) {
      const text = n.getText(file).replace(/\s+/g, " ").trim();
      // A word or more (letters), not a lone symbol, number or separator like "·" or "2026".
      if ((text.match(/\p{L}/gu)?.length ?? 0) >= 3 && !insideSiteText(n)) found.push(text.length > 50 ? `${text.slice(0, 47)}…` : text);
    }
    ts.forEachChild(n, visit);
  };
  visit(file);
  return found;
}

/** The error for a website section whose words aren't editable, or null when they all are. */
export function siteTextError(source: string): string | null {
  const words = wordsOutsideSiteText(source);
  if (!words.length) return null;
  return (
    `Owners change a website's words themselves in the editor, so every heading, paragraph, label and button text goes in <SiteText id="…"> (import it from "@one/kit"; each id unique in the section, like "hero_title"), and every photo in <SitePhoto id="…" src={…} alt="…">. ` +
    `Words written straight into the code here: ${words.map((w) => `"${w}"`).join(", ")}. Repeating items (cards, seasons) go through useSiteItems with their words in SiteText: const seasons = useSiteItems("seasons", SEASONS), then <div {...siteItem("seasons", s.key)}><SiteText id={"season_" + s.key + "_text"}>{s.text}</SiteText></div>. Fix them and call write_component again.`
  );
}
