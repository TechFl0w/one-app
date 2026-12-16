"use client";

import { useState, useTransition } from "react";
import { Check, ImagePlus, MessageSquareText, Sparkles } from "lucide-react";
import { askAssistant } from "@/components/chat/askAssistant";
import { SITE_KINDS, SITE_PARTS, SITE_STYLES, type SiteKind, type SitePart } from "@/engine/siteStart";

type Look = { id: string; label: string; hint: string; accent: string; heading: string; body: string; radius: number };

/**
 * Website › the first step: what the site is for, which parts it starts with and a style, with a
 * preview. Or start from a design or a description, through the assistant. No street address needed.
 */
export function SiteStart({ name, likely, parts, defaults, own, address, phone, start }: {
  name: string;
  likely: SiteKind;
  /** Which parts can work for this business (live parts need the app's data behind them). */
  parts: Record<SitePart, boolean>;
  /** The parts ticked to start with, by kind. */
  defaults: Record<SiteKind, SitePart[]>;
  /** The business's own look, when it has picked one. */
  own: { accent: string; heading?: string; body?: string; radius?: number } | null;
  address: string;
  phone: string;
  start: (choice: { kind: string; parts: string[]; style: string; address?: string; phone?: string }) => Promise<{ ok?: boolean; message?: string }>;
}) {
  const looks: Look[] = [
    ...(own ? [{ id: "own", label: "Your colours", hint: "The look you already picked", accent: own.accent, heading: own.heading ?? own.body ?? "Inter", body: own.body ?? "Inter", radius: own.radius ?? 8 }] : []),
    ...SITE_STYLES.map((s) => ({ id: s.id, label: s.label, hint: s.hint, accent: s.accent, heading: ("headingFont" in s ? s.headingFont : undefined) ?? ("font" in s ? s.font : undefined) ?? "Inter", body: ("font" in s ? s.font : undefined) ?? "Inter", radius: s.radius })),
  ];
  const [kind, setKind] = useState<SiteKind>(likely);
  const [picked, setPicked] = useState<SitePart[]>(defaults[likely]);
  const [look, setLook] = useState(looks[0].id);
  const [addr, setAddr] = useState(address);
  const [tel, setTel] = useState(phone);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const style = looks.find((l) => l.id === look) ?? looks[0];

  const pickKind = (k: SiteKind) => { setKind(k); setPicked(defaults[k]); };
  const toggle = (p: SitePart) => setPicked((x) => (x.includes(p) ? x.filter((y) => y !== p) : [...x, p]));
  const make = () => run(async () => {
    setMsg(null);
    const r = await start({ kind, parts: picked, style: look === "own" ? "" : look, address: addr, phone: tel });
    if (!r.ok) setMsg(r.message ?? "Couldn’t make the website.");
  });
  const viaAssistant = (message: string) => {
    if (!askAssistant({ message, draft: true })) setMsg("Open the assistant (bottom right) and tell it about your website.");
  };
  const fonts = [...new Set([style.heading, style.body].filter((f) => f !== "Inter"))];

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_420px]">
      {fonts.length > 0 && <link rel="stylesheet" href={`https://fonts.googleapis.com/css2?${fonts.map((f) => `family=${f.replace(/ /g, "+")}:wght@500;600;700`).join("&")}&display=swap`} />}
      <div className="space-y-5">
        <section className="card p-5">
          <p className="text-sm font-semibold">Start your website</p>
          <p className="mt-1 text-[13px] text-muted">Pick a starting point. You can change every word, part and colour after, and nothing about it is fixed.</p>
          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            <div className="rounded-lg border-2 border-accent bg-accent-tint p-3 text-left">
              <Sparkles className="h-4 w-4 text-accent" aria-hidden />
              <p className="mt-2 text-sm font-medium">Pick a style</p>
              <p className="text-xs text-muted">Answer three quick questions below</p>
            </div>
            <button type="button" onClick={() => viaAssistant("Make my website look like the design I’m attaching: ")} className="rounded-lg border border-line p-3 text-left hover:border-accent">
              <ImagePlus className="h-4 w-4 text-muted" aria-hidden />
              <p className="mt-2 text-sm font-medium">Use my design</p>
              <p className="text-xs text-muted">Attach a picture or screenshot in the chat</p>
            </button>
            <button type="button" onClick={() => viaAssistant("Make my website. It’s for ")} className="rounded-lg border border-line p-3 text-left hover:border-accent">
              <MessageSquareText className="h-4 w-4 text-muted" aria-hidden />
              <p className="mt-2 text-sm font-medium">Describe it</p>
              <p className="text-xs text-muted">Tell the assistant what you want</p>
            </button>
          </div>
        </section>

        <section className="card divide-y divide-line-soft">
          <Step n={1} title="What is it for?">
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="What the website is for">
              {SITE_KINDS.map((k) => (
                <button key={k.id} type="button" role="radio" aria-checked={kind === k.id} onClick={() => pickKind(k.id)} className={`rounded-md border p-3 text-left ${kind === k.id ? "border-accent bg-accent-tint" : "border-line hover:border-accent"}`}>
                  <p className="text-sm font-medium">{k.label}</p>
                  <p className="mt-0.5 text-xs text-muted">{k.hint}</p>
                </button>
              ))}
            </div>
          </Step>
          <Step n={2} title="What’s on it?">
            <div className="grid gap-1.5 sm:grid-cols-2">
              {SITE_PARTS.map((p) => {
                const can = parts[p.id];
                const on = can && picked.includes(p.id);
                return (
                  <label key={p.id} className={`flex items-start gap-2.5 rounded-md border px-3 py-2 ${can ? "cursor-pointer border-line hover:border-accent" : "border-dashed border-line opacity-60"}`}>
                    <input type="checkbox" className="mt-0.5" checked={on} disabled={!can} onChange={() => toggle(p.id)} />
                    <span>
                      <span className="block text-sm">{p.label}</span>
                      <span className="block text-xs text-muted">{can ? p.hint : p.id === "contact" ? "Needs a clients or leads list in the app" : "Needs bookings set up in the app"}</span>
                    </span>
                  </label>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-muted">More pages, like a blog or a price list, can be added from Pages once it’s made.</p>
          </Step>
          <Step n={3} title="Pick a style">
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Style">
              {looks.map((l) => (
                <button key={l.id} type="button" role="radio" aria-checked={look === l.id} onClick={() => setLook(l.id)} className={`flex items-center gap-3 rounded-md border p-3 text-left ${look === l.id ? "border-accent bg-accent-tint" : "border-line hover:border-accent"}`}>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center text-[15px] font-semibold text-white" style={{ background: l.accent, borderRadius: Math.min(l.radius, 12), fontFamily: `"${l.heading}", serif` }}>Aa</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{l.label}</span>
                    <span className="block text-xs text-muted">{l.hint}</span>
                  </span>
                  {look === l.id && <Check className="h-4 w-4 text-accent" aria-hidden />}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">Colours and fonts for your website and booking page. The app itself keeps the Tailor Waves look.</p>
          </Step>
          <details className="px-5 py-4">
            <summary className="cursor-pointer text-sm font-medium">Address and phone <span className="font-normal text-muted">(optional)</span></summary>
            <p className="mt-1 text-xs text-muted">Only if people visit or call you. They show with directions and a tap-to-call button.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="label" htmlFor="site-address">Street address</label>
                <input id="site-address" className="input" value={addr} onChange={(e) => setAddr(e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="site-phone">Phone</label>
                <input id="site-phone" type="tel" className="input num" value={tel} onChange={(e) => setTel(e.target.value)} />
              </div>
            </div>
          </details>
          <div className="flex flex-wrap items-center justify-end gap-3 px-5 py-3">
            {msg && <p role="status" className="mr-auto text-sm text-red-700">{msg}</p>}
            <button type="button" className="btn-primary" disabled={pending} onClick={make}>{pending ? "Making it…" : "Make my website"}</button>
          </div>
        </section>
      </div>

      {/* A sketch of the first page with the picked parts and style. */}
      <aside className="lg:sticky lg:top-4 lg:self-start">
        <p className="mb-2 text-xs font-medium text-muted">Preview</p>
        <div className="overflow-hidden rounded-lg border border-line bg-white text-[#1F2328] shadow-sm" style={{ fontFamily: `"${style.body}", ui-sans-serif, system-ui, sans-serif` }} aria-hidden>
          <div className="flex items-center justify-between border-b border-black/10 px-4 py-2.5 text-[11px]">
            <span className="font-semibold" style={{ fontFamily: `"${style.heading}", serif` }}>{name}</span>
            <span className="opacity-60">{picked.filter((p) => parts[p]).map((p) => SITE_PARTS.find((x) => x.id === p)!.label.split(" ")[0]).join(" · ")}</span>
          </div>
          <div className="px-5 py-7" style={{ background: `color-mix(in srgb, ${style.accent} 10%, white)` }}>
            <p className="text-[22px] font-semibold leading-tight" style={{ fontFamily: `"${style.heading}", serif` }}>{name}</p>
            <p className="mt-1.5 text-[12px] opacity-70">Your one line about what you do</p>
            <span className="mt-4 inline-block px-3 py-1.5 text-[11px] font-medium text-white" style={{ background: style.accent, borderRadius: Math.min(style.radius, 12) }}>
              {kind === "bookings" && parts.services ? "Book now" : picked.includes("contact") ? "Get in touch" : "Call us"}
            </span>
          </div>
          <div className="space-y-2.5 px-5 py-4">
            {picked.filter((p) => parts[p]).map((p) => (
              <div key={p} className="border border-black/10 px-3 py-2.5" style={{ borderRadius: style.radius }}>
                <p className="text-[12px] font-semibold" style={{ fontFamily: `"${style.heading}", serif` }}>{SITE_PARTS.find((x) => x.id === p)!.label}</p>
                <div className="mt-1.5 h-1.5 w-3/4 rounded-full bg-black/10" />
                <div className="mt-1 h-1.5 w-1/2 rounded-full bg-black/10" />
              </div>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="px-5 py-4">
      <p className="mb-3 flex items-center gap-2 text-sm font-semibold">
        <span className="num flex h-5 w-5 items-center justify-center rounded-full bg-accent-tint text-[11px] text-accent">{n}</span>
        {title}
      </p>
      {children}
    </div>
  );
}
