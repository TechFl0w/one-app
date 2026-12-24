"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { askAssistant } from "@/components/chat/askAssistant";
import { Needle } from "@/components/brand/SewingIcons";
import { SiteFrame } from "./SiteFrame";
import { THEME_FONTS, type LibraryPart, type SiteStyle, type Theme } from "@/schema/blueprint";
import type { SiteData } from "@/sandbox/protocol";
import type { SiteCode } from "@/engine/site";
import { luminance, siteThemeVars, styleTextAdjusted } from "@/theme/theme";

export type LibraryPartView = {
  id: string;
  label: string;
  library: LibraryPart;
  code: SiteCode[string];
  /** Pages that show it (home page first) and how many of their sections. */
  usage: { pageId?: string; title: string; sections: number }[];
};

const GROUPS: { title: string; kinds: LibraryPart["kind"][] }[] = [
  { title: "Header and footer", kinds: ["header", "footer"] },
  { title: "Buttons", kinds: ["button"] },
  { title: "Sections", kinds: ["section", "card", "other"] },
];

/** Website parts that come with Tailor Waves and read the app's own data. */
const BUILT_IN = ["Services and prices", "Team", "Opening hours", "Contact form", "Reviews", "Gallery", "Booking"];

type ThemeColor = keyof NonNullable<NonNullable<Theme["colors"]>>;
/** Each site colour, and the app theme colour it falls back to (as the sandbox's Tailwind theme does). */
const COLORS: { key: keyof NonNullable<SiteStyle["colors"]>; label: string; theme: ThemeColor }[] = [
  { key: "brand", label: "Brand", theme: "accent" },
  { key: "dark", label: "Dark", theme: "ink" },
  { key: "background", label: "Background", theme: "ground" },
  { key: "soft", label: "Soft", theme: "accentTint" },
  { key: "text", label: "Text", theme: "ink" },
  { key: "highlight", label: "Highlight", theme: "accentHover" },
];
/** The app's own light colours (globals.css), shown when neither the style nor the theme sets one. */
const APP_COLORS: Partial<Record<ThemeColor, string>> = { ink: "#18191a", ground: "#fafaf8" };
/** A colour picker needs some starting value when nothing else sets one. */
const PICKER_START = "#808080";

const pagesLabel = (n: number) => (n === 1 ? "1 page" : `${n} pages`);

/**
 * Website › Library: the site's shared style and the parts its pages are built from. Changing a
 * part (through the assistant) changes every page that shows it; changing the style restyles
 * every page that uses the site style.
 */
export function SiteLibrary({ parts, style, theme, site, base, selected, pageCount, saveStyle }: {
  parts: LibraryPartView[];
  style?: SiteStyle;
  theme?: Theme;
  site: SiteData;
  /** Link to the website screen (…/website). */
  base: string;
  /** The part opened (?part=). */
  selected?: string;
  pageCount: number;
  saveStyle: (style: SiteStyle | null) => Promise<{ ok?: boolean; message?: string }>;
}) {
  const [msg, setMsg] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newPart, setNewPart] = useState("");
  const ask = (message: string, shown?: string) => {
    if (!askAssistant({ message, shown })) setMsg("The assistant isn’t available here.");
    else setMsg("Sent to the assistant.");
  };
  const open = parts.find((p) => p.id === selected);

  return (
    <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
      <StyleCard key={JSON.stringify(style ?? null)} style={style} theme={theme} save={saveStyle} />
      <div className="min-w-0">
        {open ? (
          <PartDetail part={open} theme={theme} style={style} site={site} base={base} ask={ask} />
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-start gap-3">
              <p className="min-w-0 flex-1 text-sm text-muted">
                {parts.length
                  ? `Your ${pagesLabel(pageCount)} are built from these parts. Change a part and every page that shows it changes with it.`
                  : "Your pages don’t share any parts yet. Build a library from the site, and a new button or header changes every page at once."}
              </p>
              {parts.length ? (
                <button type="button" className="btn-primary px-3 py-2" aria-expanded={adding} onClick={() => setAdding((a) => !a)}>
                  <Sparkles className="h-4 w-4" /> Ask for a new part
                </button>
              ) : (
                <button type="button" className="btn-primary px-3 py-2" onClick={() => ask(BUILD_LIBRARY_MESSAGE, "Build my library from this site")}>
                  <Sparkles className="h-4 w-4" /> Build my library from this site
                </button>
              )}
            </div>
            {adding && (
              <form
                className="card mb-4 p-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  const what = newPart.trim();
                  if (!what) return;
                  ask(`Add a part to the website library: ${what}\nMake it a library part (write_component with library { kind, name, description }) that follows the website style, and tell me which pages could use it.`, `New library part: ${what}`);
                  setNewPart("");
                  setAdding(false);
                }}
              >
                <label htmlFor="new-part" className="label">What part do you need?</label>
                <textarea id="new-part" className="input min-h-16" value={newPart} onChange={(e) => setNewPart(e.target.value)} placeholder="A price card with a title, price, three bullet points and a Book button" />
                <div className="mt-3 flex justify-end gap-2">
                  <button type="button" className="btn-ghost px-3 py-2" onClick={() => setAdding(false)}>Cancel</button>
                  <button className="btn-primary px-3 py-2" disabled={!newPart.trim()}><Needle className="h-4 w-4" /> Ask the assistant</button>
                </div>
              </form>
            )}
            {msg && <p className="mb-3 text-[13px] text-muted" role="status">{msg}</p>}
            {GROUPS.map((g) => {
              const list = parts.filter((p) => g.kinds.includes(p.library.kind));
              if (!list.length) return null;
              return (
                <section key={g.title} className="mb-6">
                  <h2 className="mb-2 text-[13px] font-semibold text-ink">{g.title}</h2>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {list.map((p) => (
                      <Link key={p.id} href={`${base}?view=library&part=${p.id}`} className="card group block overflow-hidden hover:border-[color-mix(in_srgb,var(--ink)_22%,var(--line))]">
                        <div className="pointer-events-none relative h-36 overflow-hidden border-b border-line bg-ground">
                          <div className="origin-top-left scale-[0.5]" style={{ width: "200%" }}>
                            <SiteFrame componentId={p.id} title={p.label} compiled={p.code.compiled} css={p.code.css} library={p.code.library} props={{}} site={site} theme={theme} style={style} bookHref={null} contact={null} preview />
                          </div>
                        </div>
                        <div className="p-3">
                          <div className="flex items-center gap-2">
                            <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.label}</span>
                            <span className="num shrink-0 text-xs text-muted">{p.usage.length ? `On ${pagesLabel(p.usage.length)}` : "Not used yet"}</span>
                          </div>
                          {p.library.description && <p className="mt-1 line-clamp-2 text-[13px] text-muted">{p.library.description}</p>}
                        </div>
                      </Link>
                    ))}
                  </div>
                </section>
              );
            })}
            <section>
              <h2 className="mb-2 text-[13px] font-semibold text-ink">Built in</h2>
              <p className="mb-2 text-[13px] text-muted">These come with Tailor Waves and show your app’s own services, prices, team and hours. They follow the style too.</p>
              <div className="flex flex-wrap gap-1.5">
                {BUILT_IN.map((b) => (
                  <span key={b} className="rounded-md border border-line bg-card px-2.5 py-1 text-[13px] text-muted">{b}</span>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

function PartDetail({ part, theme, style, site, base, ask }: { part: LibraryPartView; theme?: Theme; style?: SiteStyle; site: SiteData; base: string; ask: (message: string, shown?: string) => void }) {
  const [request, setRequest] = useState("");
  const pages = part.usage.length;
  const send = () => {
    const what = request.trim();
    if (!what) return;
    ask(
      `Change the website library part ${part.library.name} (${part.id}): ${what}\nEdit that part itself (read_component, then edit_component) so every page that shows it changes. Don't copy it into the pages.`,
      `Change ${part.label}: ${what}`,
    );
    setRequest("");
  };
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <Link href={`${base}?view=library`} className="text-muted hover:text-ink">Library</Link>
        <span className="text-faint">/</span>
        <span className="font-medium">{part.label}</span>
        <span className="num ml-auto text-xs text-muted">{pages ? `On ${pagesLabel(pages)}` : "Not used yet"}</span>
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_260px]">
        <div className="min-w-0 space-y-4">
          <div className="card overflow-hidden">
            <div className="border-b border-line bg-ground p-4">
              <SiteFrame componentId={part.id} title={part.label} compiled={part.code.compiled} css={part.code.css} library={part.code.library} props={{}} site={site} theme={theme} style={style} bookHref={null} contact={null} preview />
            </div>
            {part.library.description && <p className="p-4 text-sm text-muted">{part.library.description}</p>}
          </div>
          <div className="card p-4">
            <label htmlFor="part-change" className="label">Change it</label>
            <textarea id="part-change" className="input min-h-20" value={request} onChange={(e) => setRequest(e.target.value)} placeholder="Make it a pill with a small arrow, and a little bigger on phones" />
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 text-[13px] text-muted">{pages ? `The change shows on all ${pagesLabel(pages)} at once. You can undo it from the chat.` : "Nothing shows it yet, so the change is safe to try."}</p>
              <button type="button" className="btn-primary px-3 py-2" onClick={send} disabled={!request.trim()}>
                <Needle className="h-4 w-4" /> Ask the assistant
              </button>
            </div>
          </div>
        </div>
        <aside className="card h-fit p-4">
          <h2 className="mb-2 text-[13px] font-semibold">Used on</h2>
          {pages ? (
            <ul className="space-y-1.5 text-sm">
              {part.usage.map((u) => (
                <li key={u.pageId ?? "home"} className="flex items-center gap-2">
                  <Link href={`${base}?view=page${u.pageId ? `&page=${u.pageId}` : ""}`} className="min-w-0 flex-1 truncate hover:underline">{u.title}</Link>
                  {u.sections > 1 && <span className="num text-xs text-muted">{u.sections} sections</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-muted">No page shows it yet. Ask the assistant to use it on a page.</p>
          )}
        </aside>
      </div>
    </div>
  );
}

function StyleCard({ style, theme, save }: { style?: SiteStyle; theme?: Theme; save: (style: SiteStyle | null) => Promise<{ ok?: boolean; message?: string }> }) {
  const [draft, setDraft] = useState<SiteStyle>(style ?? {});
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const fonts = [...new Set([...THEME_FONTS, ...[style?.headingFont, style?.bodyFont].filter((f): f is string => !!f)])];
  const setColor = (k: keyof NonNullable<SiteStyle["colors"]>, v: string) => setDraft((d) => ({ ...d, colors: { ...d.colors, [k]: v.toUpperCase() } }));
  const submit = (next: SiteStyle | null) =>
    start(async () => {
      const r = await save(next);
      setMsg(r.message ? { text: r.message, bad: !r.ok } : null);
    });
  const changed = JSON.stringify(draft) !== JSON.stringify(style ?? {});
  // A text colour that wouldn't read on the background is shown adjusted on the site; say so.
  const wantText = draft.colors?.text ?? draft.colors?.dark;
  const shownText = siteThemeVars(theme, draft)["--ink"];
  const textNote = wantText && shownText && styleTextAdjusted(theme, draft)
    ? `Your text colour shows a little ${luminance(shownText) > luminance(wantText) ? "lighter" : "darker"} on the site, so it stays easy to read on the background.`
    : null;
  return (
    <form
      className="card h-fit"
      onSubmit={(e) => {
        e.preventDefault();
        submit(draft);
      }}
    >
      <div className="space-y-4 p-4">
        <div>
          <h2 className="text-sm font-semibold">Style</h2>
          <p className="mt-0.5 text-[13px] text-muted">Shared by every page and part. Empty means your app’s theme.</p>
        </div>
        <fieldset>
          <legend className="label">Colours</legend>
          <div className="grid grid-cols-2 gap-2">
            {COLORS.map((c) => {
              const v = draft.colors?.[c.key];
              return (
                <label key={c.key} className="flex items-center gap-2 rounded-md border border-line px-2 py-1.5 text-[13px]">
                  <input type="color" aria-label={`${c.label} colour`} value={v ?? theme?.colors?.[c.theme] ?? APP_COLORS[c.theme] ?? PICKER_START} onChange={(e) => setColor(c.key, e.target.value)} className="h-6 w-6 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0" />
                  <span className="min-w-0">
                    <span className="block truncate">{c.label}</span>
                    <span className="num block text-[11px] text-muted">{v ?? "Theme"}</span>
                  </span>
                </label>
              );
            })}
          </div>
          {textNote && <p className="mt-2 text-xs text-muted">{textNote}</p>}
        </fieldset>
        <StylePreview theme={theme} style={draft} />
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label" htmlFor="style-heading">Headings</label>
            <select id="style-heading" className="input" value={draft.headingFont ?? ""} onChange={(e) => setDraft((d) => ({ ...d, headingFont: e.target.value || undefined }))}>
              <option value="">Theme</option>
              {fonts.map((f) => <option key={f}>{f}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="style-body">Text</label>
            <select id="style-body" className="input" value={draft.bodyFont ?? ""} onChange={(e) => setDraft((d) => ({ ...d, bodyFont: e.target.value || undefined }))}>
              <option value="">Theme</option>
              {fonts.map((f) => <option key={f}>{f}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="style-radius">Corners</label>
          <div className="flex items-center gap-2">
            <input id="style-radius" type="range" min={0} max={32} value={draft.radius ?? 8} onChange={(e) => setDraft((d) => ({ ...d, radius: Number(e.target.value) }))} className="min-w-0 flex-1 accent-[var(--accent)]" />
            <span className="num w-10 text-right text-[13px] text-muted">{draft.radius !== undefined ? `${draft.radius}px` : "Theme"}</span>
          </div>
        </div>
        <fieldset>
          <legend className="label">Buttons</legend>
          <div className="grid grid-cols-3 gap-1.5">
            {(["square", "rounded", "pill"] as const).map((b) => (
              <button key={b} type="button" aria-pressed={draft.buttons === b} onClick={() => setDraft((d) => ({ ...d, buttons: d.buttons === b ? undefined : b }))} className={`border px-2 py-1.5 text-[13px] capitalize ${b === "pill" ? "rounded-full" : b === "rounded" ? "rounded-md" : "rounded-none"} ${draft.buttons === b ? "border-accent bg-accent-tint text-ink" : "border-line text-muted hover:text-ink"}`}>
                {b}
              </button>
            ))}
          </div>
        </fieldset>
        {msg && <p className={`text-[13px] ${msg.bad ? "text-bad" : "text-muted"}`} role="status">{msg.text}</p>}
      </div>
      <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
        {style && <button type="button" className="btn-ghost px-3 py-2" disabled={pending} onClick={() => submit(null)}>Use app theme</button>}
        <button className="btn-primary px-3 py-2" disabled={pending || !changed}>{pending ? "Saving…" : "Save"}</button>
      </div>
    </form>
  );
}

/** What "Build my library from this site" asks the assistant (docs/generated-code.md › Moving a site to the library). */
export const BUILD_LIBRARY_MESSAGE =
  "Build my website library from the site as it is now. Follow the steps for moving a site to the library: read every page's component, save the shared colours, fonts, corners and button shape as the website style, " +
  "make the header, footer, buttons and repeated sections library parts, then rewrite each page to import them instead of its own copies. Keep every page looking the same: check each page after, and tell me what you changed. " +
  "Nothing should look different to visitors.";

/** How the style looks on the website, as it changes: text on the background, a button and a brand band. */
function StylePreview({ theme, style }: { theme?: Theme; style: SiteStyle }) {
  const v = siteThemeVars(theme, style);
  const ground = v["--ground"] ?? APP_COLORS.ground!;
  const ink = v["--ink"] ?? APP_COLORS.ink!;
  const accent = v["--accent"] ?? "#0E4F63";
  const onAccent = v["--on-accent"] ?? "#FFFFFF";
  const radius = v["--button-radius"] ?? "6px";
  return (
    <div aria-label="Style preview" className="overflow-hidden rounded-md border border-line text-[13px]">
      <div className="px-3 py-2.5" style={{ background: ground, color: ink, fontFamily: v["--font-body"] }}>
        <p className="font-semibold" style={{ fontFamily: v["--font-heading"] ?? v["--font-body"] }}>Your heading</p>
        <p className="mt-0.5" style={{ color: v["--muted"] ?? ink, opacity: v["--muted"] ? 1 : 0.7 }}>Body text on your background.</p>
        <span className="mt-2 inline-block px-2.5 py-1 font-medium" style={{ background: accent, color: onAccent, borderRadius: radius }}>Get a quote</span>
      </div>
      <div className="px-3 py-2 text-center font-medium" style={{ background: accent, color: onAccent }}>A band in your brand colour</div>
    </div>
  );
}
