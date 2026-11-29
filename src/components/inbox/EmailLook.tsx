"use client";

import { useMemo, useState, useTransition } from "react";
import { ImagePlus } from "lucide-react";
import { renderEmailHtml, type EmailBrand, type EmailStyle } from "@/email/html";

const SWATCHES = ["#17694F", "#2B6CB0", "#0E7490", "#6B46C1", "#B42318", "#C2410C", "#B7791F", "#1F1B14"];
const SAMPLE = "Hi Ana,\n\nJust a reminder of Biscuit's groom on Tuesday, Dec 1 at 10:00 a.m.\n\nNeed to change it? Manage your booking: https://example.com/manage\n\nSee you soon!";

/** "How your emails look": colour, logo, sign-off and footer, with a live preview. */
export function EmailLook({
  initial,
  themeAccent,
  brand,
  save,
  uploadLogo,
  setLogo,
}: {
  initial: EmailStyle;
  themeAccent: string;
  brand: EmailBrand;
  save: (style: EmailStyle) => Promise<{ ok: boolean; message?: string }>;
  uploadLogo: (name: string, size: number, mime: string) => Promise<{ ok: boolean; message?: string; url?: string; path?: string }>;
  setLogo: (path: string, name: string) => Promise<{ ok: boolean; message?: string }>;
}) {
  const [style, setStyle] = useState<EmailStyle>({ accent: initial.accent ?? themeAccent, logo: initial.logo ?? true, signature: initial.signature ?? "", footer: initial.footer ?? true });
  const [logoUrl, setLogoUrl] = useState(brand.logoUrl ?? null);
  const [msg, setMsg] = useState<{ ok: boolean; message?: string } | null>(null);
  const [pending, start] = useTransition();
  const [uploading, setUploading] = useState(false);
  const set = (patch: Partial<EmailStyle>) => { setStyle((s) => ({ ...s, ...patch })); setMsg(null); };
  const html = useMemo(() => renderEmailHtml(SAMPLE, { ...brand, logoUrl }, style), [brand, logoUrl, style]);

  const pickLogo = async (f: File) => {
    setUploading(true);
    const r = await uploadLogo(f.name, f.size, f.type);
    if (!r.ok || !r.url || !r.path) {
      setUploading(false);
      return setMsg({ ok: false, message: r.message ?? "Couldn’t upload." });
    }
    const put = await fetch(r.url, { method: "PUT", body: f, headers: { "content-type": f.type } }).catch(() => null);
    const saved = put?.ok ? await setLogo(r.path, f.name) : { ok: false, message: "Couldn’t upload the logo." };
    setUploading(false);
    if (!saved.ok) return setMsg(saved);
    setLogoUrl(URL.createObjectURL(f));
    set({ logo: true });
  };

  return (
    <section className="card grid gap-6 p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="space-y-5">
        <div>
          <h2 className="font-semibold">How your emails look</h2>
          <p className="text-sm text-muted">Every email — confirmations, reminders, quotes, invoices, your replies — uses this.</p>
        </div>
        <div>
          <p className="label">Logo</p>
          <div className="flex items-center gap-3">
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- local preview or signed link
              <img src={logoUrl} alt="" className="h-12 w-12 rounded-xl border border-line object-cover" />
            ) : (
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-ground text-muted"><ImagePlus className="h-5 w-5" /></span>
            )}
            <label className="btn-ghost cursor-pointer px-4 py-1.5 text-sm">
              {uploading ? "Uploading…" : logoUrl ? "Change logo" : "Upload logo"}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => e.target.files?.[0] && void pickLogo(e.target.files[0])} />
            </label>
            {logoUrl && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={style.logo !== false} onChange={(e) => set({ logo: e.target.checked })} /> Show it
              </label>
            )}
          </div>
          <p className="mt-1 text-xs text-muted">Also used on your booking page and website.</p>
        </div>
        <div>
          <p className="label">Colour</p>
          <div className="flex flex-wrap items-center gap-2">
            {SWATCHES.map((c) => (
              <button key={c} type="button" onClick={() => set({ accent: c })} className={`h-8 w-8 rounded-full ${style.accent?.toLowerCase() === c.toLowerCase() ? "ring-2 ring-ink ring-offset-2" : ""}`} style={{ background: c }} aria-label={c} />
            ))}
            <input type="color" value={style.accent ?? themeAccent} onChange={(e) => set({ accent: e.target.value })} className="h-8 w-10 cursor-pointer rounded-lg border border-line bg-card" aria-label="Pick a colour" />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="email-sign">Sign-off</label>
          <textarea id="email-sign" className="input" rows={2} maxLength={300} placeholder={`— The team at ${brand.name}`} value={style.signature ?? ""} onChange={(e) => set({ signature: e.target.value })} />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={style.footer !== false} onChange={(e) => set({ footer: e.target.checked })} />
          Address and phone at the bottom {!brand.address && !brand.phone && <span className="text-muted">(add them in Settings › Website)</span>}
        </label>
        <div className="flex items-center gap-3">
          <button type="button" className="btn-primary" disabled={pending} onClick={() => start(async () => setMsg(await save(style)))}>{pending ? "Saving…" : "Save"}</button>
          {msg?.message && <span className={`text-sm ${msg.ok ? "text-accent" : "text-red-700"}`}>{msg.message}</span>}
        </div>
      </div>
      <div>
        <p className="label">Preview</p>
        <iframe title="Email preview" srcDoc={html} sandbox="" className="h-[440px] w-full rounded-2xl border border-line bg-[#F7F5F0]" />
      </div>
    </section>
  );
}
