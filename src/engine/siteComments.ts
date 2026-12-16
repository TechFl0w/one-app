/**
 * Comments the owner leaves on their website preview ("make this shorter", "this should be green"),
 * turned into one message for the assistant. Each says which section (by id) and which element
 * (tag, text, and for custom sections a CSS path into the component), so the assistant can find it.
 */

export interface SiteCommentTarget {
  /** A section id, or "nav" / "footer" for Tailor Waves' top bar and footer. */
  sectionId: string;
  sectionType: string;
  /** Custom sections: the component that draws it. */
  component?: string;
  tag: string;
  text: string;
  /** Custom sections: where in the component (CSS path from its root). */
  path?: string;
}

export interface SiteComment {
  target: SiteCommentTarget;
  text: string;
}

const SECTION_LABEL: Record<string, string> = {
  nav: "Top bar",
  footer: "Footer",
  hero: "Hero",
  banner: "Banner",
  services: "Services",
  team: "Team",
  about: "About",
  features: "Points",
  cta: "Closing button",
  gallery: "Gallery",
  reviews: "Reviews",
  hours: "Hours & visit",
  contact: "Contact form",
  custom: "Custom section",
};

const TAG_LABEL: Record<string, string> = {
  h1: "heading", h2: "heading", h3: "heading", h4: "heading", p: "text", span: "text", a: "link", button: "button",
  img: "photo", svg: "icon", li: "list item", blockquote: "quote", input: "field", textarea: "field", form: "form",
};

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** A short name for what was clicked, for the editor's list: "Hero · heading “Fresh cuts…”". */
export function commentLabel(t: SiteCommentTarget): string {
  const section = SECTION_LABEL[t.sectionType] ?? t.sectionType;
  const what = TAG_LABEL[t.tag] ?? "part";
  return `${section} · ${what}${t.text ? ` “${clip(t.text, 40)}”` : ""}`;
}

/** The message for the assistant: every comment with where it is. */
export function siteCommentsMessage(comments: SiteComment[], page?: { id: string; title: string }): string {
  const where = page ? `the landing page “${page.title}” (${page.id})` : "the website’s home page";
  const lines = comments.map((c, i) => {
    const t = c.target;
    const section =
      t.sectionId === "nav" || t.sectionId === "footer"
        ? `Tailor Waves’ ${SECTION_LABEL[t.sectionId].toLowerCase()}`
        : `section ${t.sectionId} (${t.sectionType}${t.component ? `, component ${t.component}` : ""})`;
    const el = `<${t.tag}>${t.text ? ` “${clip(t.text, 120)}”` : ""}${t.path ? ` at ${t.path}` : ""}`;
    return `${i + 1}. In ${section}, on ${el}:\n   ${c.text.trim().replace(/\n+/g, "\n   ")}`;
  });
  return [
    `I left ${comments.length === 1 ? "a comment" : `${comments.length} comments`} on ${where}. Change the website to address ${comments.length === 1 ? "it" : "each one"} (keep section ids; for a custom section, update its component):`,
    "",
    ...lines,
  ].join("\n");
}

/** What the owner sees in the chat: their own words, numbered, without the technical details. */
export function siteCommentsShown(comments: SiteComment[]): string {
  return [`Website comments:`, ...comments.map((c, i) => `${i + 1}. ${commentLabel(c.target)} — ${c.text.trim()}`)].join("\n");
}
