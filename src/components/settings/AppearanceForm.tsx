"use client";

import { useState, useTransition } from "react";
import { Check, Monitor, Moon, Sun } from "lucide-react";
import { Select } from "@/components/ui/Select";
import { THEME_FONTS, type Theme } from "@/schema/blueprint";
import { ACCENT_PRESETS, BUILT_IN_FONT, accentSet, themeFontsHref } from "@/theme/theme";
import { applyThemeMode, type ThemeMode } from "@/theme/mode";
import { useThemeMode } from "@/theme/useMode";
import type { FormResult } from "@/app/b/[businessId]/settings-actions";

const DEFAULT_ACCENT = "#0E4F63";
const OWN_COLOURS = ["ground", "card", "ink", "muted", "line"] as const;

function Segmented<T extends string | number>({ value, options, onChange, label }: { value: T; options: { value: T; label: React.ReactNode }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap gap-0.5 rounded-md border border-line bg-rail p-0.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`inline-flex items-center gap-1.5 rounded-[4px] px-2.5 py-1 text-xs font-medium ${value === o.value ? "bg-card text-ink shadow-[0_0_0_1px_var(--line)]" : "text-muted hover:text-ink"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Row({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-3 px-4 py-4 sm:grid-cols-[180px_1fr] sm:items-start">
      <div>
        <p className="text-sm font-medium">{title}</p>
        {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/**
 * Appearance: light or dark and where the menu sits (the app keeps the Tailor Waves look), and the
 * look clients see on the booking page and website: accent, fonts, corners, buttons. Everything is
 * stored on the blueprint theme (through a change set), so the assistant can change the same things.
 */
export function AppearanceForm({ theme, save }: { theme: Theme | null; save: (t: Theme | null) => Promise<FormResult> }) {
  const mode = useThemeMode();
  const [accent, setAccent] = useState((theme?.colors?.accent ?? DEFAULT_ACCENT).toUpperCase());
  const [hexDraft, setHexDraft] = useState(accent);
  const [font, setFont] = useState<string>(theme?.font ?? BUILT_IN_FONT);
  const [headingFont, setHeadingFont] = useState<string>(theme?.headingFont ?? "");
  const [radius, setRadius] = useState<number>(theme?.radius ?? 8);
  const [squareButtons, setSquareButtons] = useState(!!theme?.squareButtons);
  const [menu, setMenu] = useState<NonNullable<Theme["menu"]>>(theme?.menu ?? "side");
  const [ownColours, setOwnColours] = useState(OWN_COLOURS.some((k) => theme?.colors?.[k]));
  const [result, setResult] = useState<FormResult>({});
  const [pending, start] = useTransition();

  const build = (): Theme | null => {
    const colors: NonNullable<Theme["colors"]> = {};
    if (ownColours) for (const k of OWN_COLOURS) if (theme?.colors?.[k]) colors[k] = theme.colors[k];
    if (accent !== DEFAULT_ACCENT || Object.keys(colors).length) Object.assign(colors, accentSet(accent));
    const t: Theme = {
      ...(Object.keys(colors).length ? { colors } : {}),
      ...(font !== BUILT_IN_FONT ? { font: font as Theme["font"] } : {}),
      ...(headingFont && headingFont !== font ? { headingFont: headingFont as Theme["headingFont"] } : {}),
      ...(radius !== 8 ? { radius } : {}),
      ...(squareButtons ? { squareButtons } : {}),
      ...(menu !== "side" ? { menu } : {}),
    };
    return Object.keys(t).length ? t : null;
  };
  const submit = (t: Theme | null) => start(async () => setResult(await save(t)));
  const reset = () => {
    setAccent(DEFAULT_ACCENT); setHexDraft(DEFAULT_ACCENT); setFont(BUILT_IN_FONT); setHeadingFont("");
    setRadius(8); setSquareButtons(false); setMenu("side"); setOwnColours(false);
    submit(null);
  };

  const previewFonts = themeFontsHref({ font: font as Theme["font"], headingFont: (headingFont || undefined) as Theme["headingFont"] });
  const set = accentSet(accent);
  const fontOptions = THEME_FONTS.map((f) => ({ value: f, label: f === BUILT_IN_FONT ? `${f} (standard)` : f }));
  const modes: { value: ThemeMode; label: React.ReactNode }[] = [
    { value: "light", label: <><Sun className="h-3.5 w-3.5" aria-hidden /> Light</> },
    { value: "dark", label: <><Moon className="h-3.5 w-3.5" aria-hidden /> Dark</> },
    { value: "system", label: <><Monitor className="h-3.5 w-3.5" aria-hidden /> Match device</> },
  ];

  return (
    <div className="space-y-5">
      {previewFonts && <link rel="stylesheet" href={previewFonts} />}

      <section className="card divide-y divide-line-soft">
        <header className="border-b border-line px-4 py-3"><h2 className="text-sm font-semibold">The app</h2><p className="text-xs text-muted">The app keeps the Tailor Waves look for everyone.</p></header>
        <Row title="Light or dark" hint="Your choice on this device. Everyone picks their own.">
          <Segmented label="Light or dark" value={mode} options={modes} onChange={applyThemeMode} />
        </Row>
        <Row title="Menu" hint="Where the page menu sits on a computer, for your whole team. Saved with the button below.">
          <Segmented label="Menu" value={menu} onChange={setMenu} options={[{ value: "side", label: "Side" }, { value: "top", label: "Top" }, { value: "minimal", label: "Menu button only" }]} />
        </Row>
      </section>

      <section className="card divide-y divide-line-soft">
        <header className="border-b border-line px-4 py-3"><h2 className="text-sm font-semibold">Booking page and website</h2><p className="text-xs text-muted">What your clients see. Your website can also have its own style in Website › Design.</p></header>
        <Row title="Accent colour" hint="Buttons, links and highlights.">
          <div className="flex flex-wrap items-center gap-2">
            {ACCENT_PRESETS.map((p) => (
              <button
                key={p.hex}
                type="button"
                title={p.label}
                aria-label={p.label}
                aria-pressed={accent === p.hex}
                onClick={() => { setAccent(p.hex); setHexDraft(p.hex); }}
                className="flex h-7 w-7 items-center justify-center rounded-md ring-offset-2 ring-offset-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                style={{ background: p.hex, boxShadow: accent === p.hex ? `0 0 0 2px var(--card), 0 0 0 4px ${p.hex}` : undefined }}
              >
                {accent === p.hex && <Check className="h-3.5 w-3.5 text-white" aria-hidden />}
              </button>
            ))}
            <label className="ml-1 flex items-center gap-2">
              <input type="color" value={accent} onChange={(e) => { setAccent(e.target.value.toUpperCase()); setHexDraft(e.target.value.toUpperCase()); }} className="h-7 w-7 cursor-pointer rounded-md border border-line bg-card p-0.5" aria-label="Pick any colour" />
              <input
                value={hexDraft}
                onChange={(e) => { const v = e.target.value.trim(); setHexDraft(v); if (/^#[0-9a-fA-F]{6}$/.test(v)) setAccent(v.toUpperCase()); }}
                className="input num w-28 py-1.5"
                aria-label="Accent colour code"
                maxLength={7}
              />
            </label>
          </div>
        </Row>
        <Row title="Font" hint="For all text. Headings can have their own.">
          <div className="grid gap-2 sm:grid-cols-2">
            <Select ariaLabel="Font" value={font} onChange={(v) => setFont(String(v))} options={fontOptions} searchable />
            <Select ariaLabel="Heading font" value={headingFont} onChange={(v) => setHeadingFont(String(v))} options={[{ value: "", label: "Headings: same as text" }, ...fontOptions]} searchable />
          </div>
        </Row>
        <Row title="Corners" hint="How round cards and panels are.">
          <Segmented label="Corners" value={[4, 8, 12, 16].includes(radius) ? radius : -1} onChange={(v) => v > 0 && setRadius(v)} options={[
            { value: 4, label: "Sharp" }, { value: 8, label: "Standard" }, { value: 12, label: "Soft" }, { value: 16, label: "Round" },
            ...(![4, 8, 12, 16].includes(radius) ? [{ value: -1, label: `${radius}px` }] : []),
          ]} />
        </Row>
        <Row title="Buttons">
          <Segmented label="Buttons" value={squareButtons ? "match" : "standard"} onChange={(v) => setSquareButtons(v === "match")} options={[{ value: "standard", label: "Standard" }, { value: "match", label: "Match corners" }]} />
        </Row>
        {ownColours && (
          <Row title="Your own colours" hint="Background and text colours matched from a design. Used in light mode.">
            <div className="flex flex-wrap items-center gap-2">
              {OWN_COLOURS.filter((k) => theme?.colors?.[k]).map((k) => (
                <span key={k} className="inline-flex items-center gap-1.5 rounded border border-line px-1.5 text-xs leading-[22px] text-muted">
                  <span className="h-2.5 w-2.5 rounded-[2px] border border-line" style={{ background: theme!.colors![k] }} />{k}
                </span>
              ))}
              <button type="button" className="btn-ghost px-2.5 py-1 text-xs" onClick={() => setOwnColours(false)}>Use standard colours</button>
            </div>
          </Row>
        )}

        {/* Live preview with the picked settings (light). */}
        <div className="px-4 py-4">
          <p className="mb-2 text-xs font-medium text-muted">Preview</p>
          <div
            className="rounded-lg border border-line bg-ground p-4"
            style={{
              ["--accent" as string]: set.accent, ["--accent-hover" as string]: set.accentHover, ["--accent-tint" as string]: set.accentTint,
              fontFamily: `"${font}", ui-sans-serif, system-ui, sans-serif`,
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border border-line bg-card p-4" style={{ borderRadius: radius }}>
              <div>
                <h3 className="text-[15px] font-semibold" style={{ fontFamily: headingFont ? `"${headingFont}", ui-serif, Georgia, serif` : undefined }}>Book a visit</h3>
                <p className="mt-1 text-xs text-muted">Pick a time that suits you</p>
                <span className="mt-2 inline-flex items-center gap-1.5 rounded px-1.5 text-xs font-medium leading-[18px]" style={{ background: "var(--accent-tint)", color: "var(--accent)" }}>
                  <span className="h-1.5 w-1.5 rounded-[2px]" style={{ background: "var(--accent)" }} />Open today
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="btn-ghost" style={{ borderRadius: squareButtons ? Math.min(radius, 12) : 6 }}>See prices</span>
                <span className="btn-primary" style={{ background: set.accent, color: "#fff", borderRadius: squareButtons ? Math.min(radius, 12) : 6 }}>Book now</span>
              </div>
            </div>
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-2 px-4 py-3">
          {result.message && <p role="status" className={`mr-auto text-sm ${result.ok ? "text-accent" : "text-red-700"}`}>{result.message}</p>}
          <button type="button" className="btn-ghost" disabled={pending} onClick={reset}>Reset to standard</button>
          <button type="button" className="btn-primary" disabled={pending || !/^#[0-9a-fA-F]{6}$/.test(hexDraft)} onClick={() => submit(build())}>{pending ? "Saving…" : "Save"}</button>
        </footer>
      </section>
    </div>
  );
}
