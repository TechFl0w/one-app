import { Fragment, type ReactNode } from "react";

/**
 * The bit of markdown assistant replies use: paragraphs, bullet and numbered lists, tables, **bold**,
 * *italic*, `code` and [links](https://…). Built as React elements, never as HTML, so a reply
 * can't inject markup. WhatsApp/Telegram can later render the same text their own way.
 */
export function Markdown({ text, className = "", ...rest }: { text: string; className?: string; "data-role"?: string }) {
  return <div {...rest} className={`space-y-2 ${className}`}>{blocks(text)}</div>;
}

type Block = { kind: "p"; lines: string[] } | { kind: "ul" | "ol"; items: string[] } | { kind: "h"; text: string } | { kind: "table"; rows: string[][] };

/** "| a | b |" → ["a", "b"]; null for lines that aren't table rows. */
const cells = (line: string) => (/^\s*\|.*\|\s*$/.test(line) ? line.trim().slice(1, -1).split("|").map((c) => c.trim()) : null);
const isRule = (row: string[]) => row.length > 0 && row.every((c) => /^:?-{2,}:?$/.test(c));

function parse(text: string): Block[] {
  const out: Block[] = [];
  for (const raw of text.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const num = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    const head = /^#{1,4}\s+(.*)$/.exec(line);
    const row = cells(line);
    const last = out.at(-1);
    if (!line.trim()) out.push({ kind: "p", lines: [] });
    else if (row) {
      // The |---|---| line under the header is only markup.
      if (last?.kind === "table") {
        if (!isRule(row)) last.rows.push(row);
      } else if (!isRule(row)) out.push({ kind: "table", rows: [row] });
    }
    else if (head) out.push({ kind: "h", text: head[1] });
    else if (bullet) {
      if (last?.kind === "ul") last.items.push(bullet[1]);
      else out.push({ kind: "ul", items: [bullet[1]] });
    } else if (num) {
      if (last?.kind === "ol") last.items.push(num[1]);
      else out.push({ kind: "ol", items: [num[1]] });
    }
    else if (last?.kind === "p") last.lines.push(line);
    else out.push({ kind: "p", lines: [line] });
  }
  return out.filter((b) => b.kind !== "p" || b.lines.length);
}

function blocks(text: string): ReactNode[] {
  return parse(text).map((b, i) => {
    if (b.kind === "h") return <p key={i} className="font-semibold">{inline(b.text)}</p>;
    if (b.kind === "table") {
      const [head, ...body] = b.rows;
      return (
        <div key={i} className="overflow-x-auto rounded-md border border-line">
          <table className="w-full text-left text-[0.92em]">
            <thead className="bg-ground">
              <tr>{head.map((c, j) => <th key={j} className="border-b border-line px-2 py-1 font-semibold">{inline(c)}</th>)}</tr>
            </thead>
            <tbody>
              {body.map((r, j) => (
                <tr key={j} className="border-b border-line-soft last:border-0">{r.map((c, k) => <td key={k} className="px-2 py-1 align-top">{inline(c)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    if (b.kind === "p") return <p key={i}>{b.lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{inline(l)}</Fragment>)}</p>;
    const List = b.kind === "ul" ? "ul" : "ol";
    return (
      <List key={i} className={`space-y-1 pl-5 ${b.kind === "ul" ? "list-disc" : "list-decimal"}`}>
        {b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}
      </List>
    );
  });
}

/**
 * Inline markup: **bold**, __bold__, `code`, [label](https://…), bare https://… addresses and
 * *italic*. Bold and italic can hold a link ("**[AMD fender](https://…)**"), so their insides are
 * read again. A bare address becomes a link too, without the full stop or comma after it, and so
 * does a plain web address like "manciniracing.com" or "www.jegs.com/parts" (common endings only,
 * never part of an email address), opened over https.
 */
const DOMAIN = String.raw`(?<![\w@/.-])(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+(?:com|ca|net|org|co|io|us|biz|shop|store|info|uk|au|de|nl|eu)(?![A-Za-z0-9-])(?:\/[^\s<>()[\]]*)?`;
const TOKEN = new RegExp(String.raw`(\*\*[^*]+\*\*|__[^_]+__|` + "`[^`]+`" + String.raw`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>()[\]]+|${DOMAIN}|\*[^*\s][^*]*\*|_[^_\s][^_]*_)`, "g");
const IS_DOMAIN = new RegExp(`^${DOMAIN}$`);

const linkClass = "font-medium text-accent underline underline-offset-2 hover:text-ink transition-colors";

export function inline(s: string, inLink = false): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of s.matchAll(TOKEN)) {
    if (m.index < at) continue;
    if (m.index > at) out.push(s.slice(at, m.index));
    let t = m[0];
    const k = `${m.index}`;
    if (t.startsWith("**") || t.startsWith("__")) out.push(<strong key={k} className="font-semibold">{inline(t.slice(2, -2), inLink)}</strong>);
    else if (t.startsWith("`")) out.push(<code key={k} className="num rounded border border-line-soft bg-ground px-1 py-px text-[0.88em]">{t.slice(1, -1)}</code>);
    else if (t.startsWith("[")) {
      const [, label, href] = /^\[([^\]]+)\]\((.+)\)$/.exec(t)!;
      out.push(<a key={k} href={href} target="_blank" rel="noopener noreferrer" className={linkClass}>{inline(label, true)}</a>);
    } else if (t.startsWith("http") || IS_DOMAIN.test(t)) {
      // "…see https://amd.com/fender." — the full stop belongs to the sentence, not the address.
      t = t.replace(/[.,;:!?'"]+$/, "");
      // Inside a link's label it stays text: a link can't hold another link.
      if (inLink) out.push(t);
      else out.push(<a key={k} href={t.startsWith("http") ? t : `https://${t}`} target="_blank" rel="noopener noreferrer" className={`${linkClass} break-all`}>{t}</a>);
    } else out.push(<em key={k}>{inline(t.slice(1, -1), inLink)}</em>);
    at = m.index + t.length;
  }
  if (at < s.length) out.push(s.slice(at));
  return out;
}
