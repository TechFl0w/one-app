/**
 * Comments the owner pins on an app page ("these cards look empty", a box drawn around a column:
 * "too tall"), turned into one message for the assistant. Each says which block (id, type, and for
 * a custom screen its component and a CSS path into it), so the change lands exactly there, and the
 * message asks the assistant to leave everything that wasn't commented on as it is.
 */

export interface PageCommentBlock {
  id: string;
  type: string;
  /** The block's title, if it has one. */
  title?: string;
  /** Custom blocks: the component that draws it. */
  component?: string;
}

export type PageCommentTarget =
  /** A click on one thing. */
  | { kind: "element"; block: PageCommentBlock; tag: string; text: string; /** Inside a custom screen: a CSS path from its root. */ path?: string }
  /**
   * A box drawn around an area. `blocks`: the blocks it covers, each with where in that block the
   * box is (fractions 0–1 of its width/height) and the words visible inside the box.
   */
  | { kind: "area"; blocks: { block: PageCommentBlock; left: number; top: number; right: number; bottom: number; text: string }[] };

export interface PageComment {
  target: PageCommentTarget;
  text: string;
}

const BLOCK_LABEL: Record<string, string> = {
  table: "Table", board: "Board", calendar: "Calendar", gallery: "Gallery", form: "Form", number: "Number", chart: "Chart",
  list: "List", messages: "Messages", buttons: "Buttons", notes: "Notes", details: "Details", document: "Document",
  activity: "Activity", header: "Greeting", custom: "Screen",
};
const TAG_LABEL: Record<string, string> = {
  h1: "heading", h2: "heading", h3: "heading", h4: "heading", p: "text", span: "text", a: "link", button: "button",
  img: "picture", svg: "icon", li: "list item", input: "field", textarea: "field", td: "cell", th: "column", tr: "row", article: "card",
};

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const blockName = (b: PageCommentBlock) => `${BLOCK_LABEL[b.type] ?? b.type}${b.title ? ` “${clip(b.title, 30)}”` : ""}`;
const pct = (n: number) => `${Math.round(Math.min(1, Math.max(0, n)) * 100)}%`;

/** A short name for what was picked, for the page's list: "Board “Content” · card “The Point Grey Gun”". */
export function pageCommentLabel(t: PageCommentTarget): string {
  if (t.kind === "area") {
    const names = t.blocks.map((b) => blockName(b.block));
    return names.length ? `Area · ${clip(names.join(", "), 60)}` : "Area";
  }
  return `${blockName(t.block)} · ${TAG_LABEL[t.tag] ?? "part"}${t.text ? ` “${clip(t.text, 40)}”` : ""}`;
}

function blockRef(b: PageCommentBlock): string {
  return `block ${b.id} (${b.type}${b.title ? `, “${clip(b.title, 60)}”` : ""}${b.component ? `, component ${b.component}` : ""})`;
}

function where(t: PageCommentTarget): string {
  if (t.kind === "element") return `In ${blockRef(t.block)}, on <${t.tag}>${t.text ? ` “${clip(t.text, 120)}”` : ""}${t.path ? ` at ${t.path}` : ""}`;
  if (!t.blocks.length) return "On an empty area of the page";
  const parts = t.blocks.map((b) => {
    const whole = b.left <= 0.02 && b.top <= 0.02 && b.right >= 0.98 && b.bottom >= 0.98;
    const box = whole ? "the whole block" : `the area from ${pct(b.left)}–${pct(b.right)} across and ${pct(b.top)}–${pct(b.bottom)} down`;
    return `${box} of ${blockRef(b.block)}${b.text ? ` (showing: “${clip(b.text, 200)}”)` : ""}`;
  });
  return `On a box drawn around ${parts.join("; and ")}`;
}

/** The message for the assistant: every comment with where it is, and to change nothing else. */
export function pageCommentsMessage(comments: PageComment[], page: { id: string; label: string }): string {
  const n = comments.length;
  return [
    `I left ${n === 1 ? "a comment" : `${n} comments`} on the page “${page.label}” (${page.id}). ` +
      `Change ${n === 1 ? "that part" : "each part"} to address ${n === 1 ? "it" : "them"}, and keep everything I didn't comment on as it is ` +
      `(same blocks, sizes, fields and content; for a custom screen, edit its component with edit_component rather than rewriting it):`,
    "",
    ...comments.map((c, i) => `${i + 1}. ${where(c.target)}:\n   ${c.text.trim().replace(/\n+/g, "\n   ")}`),
  ].join("\n");
}

/** What the owner sees in the chat: their own words, numbered, without the technical details. */
export function pageCommentsShown(comments: PageComment[], pageLabel: string): string {
  return [`Comments on ${pageLabel}:`, ...comments.map((c, i) => `${i + 1}. ${pageCommentLabel(c.target)} — ${c.text.trim()}`)].join("\n");
}
