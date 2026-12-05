"use client";

import { useState } from "react";
import { MousePointerClick } from "lucide-react";
import { useEditOptional } from "@/components/edit/editContext";
import type { Catalog } from "@/booking/service";
import type { Blueprint, Site, SitePage } from "@/schema/blueprint";
import { publishableSections, setSectionText, type SiteCode } from "@/engine/site";
import { SiteView } from "./SiteView";

const noContact = async () => ({ message: "This is a preview — the form works on your live website." });

/**
 * The website as visitors see it, with its words click-to-type. Links and the contact form don't
 * go anywhere here; Save publishes the words through the same change set as the section editor.
 */
export function SiteLiveEditor({ bp, site, catalog, photos, bookHref, currency, code, capture, page }: { /** A landing page instead of the home page. */ page?: SitePage; bp: Blueprint; site: Site; catalog: Catalog | null; photos: Record<string, string>; bookHref: string | null; currency: string; code?: SiteCode; capture?: { keys: Record<string, string>; save: (sectionId: string, key: string, html: string) => Promise<unknown> } }) {
  const edit = useEditOptional();
  const original = page?.sections ?? site.sections;
  const [sections, setSections] = useState(original);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  if (!edit) return null;

  const save = async () => {
    setBusy(true);
    setMsg(null);
    const err = page
      ? await edit.applyNow([{ op: "putSitePage", page: { ...page, sections: publishableSections(sections) } }], `Edit the words of ${page.title}`)
      : await edit.applyNow([{ op: "setSite", site: { ...site, sections: publishableSections(sections) } }], "Edit the website’s words");
    setBusy(false);
    if (err) return setMsg({ text: err, bad: true });
    setDirty(false);
    setMsg({ text: "Saved — your website is updated." });
  };

  return (
    <div className="overflow-hidden rounded-card border border-line">
      <div className="flex flex-wrap items-center gap-3 border-b border-line bg-card px-4 py-2.5">
        <MousePointerClick className="h-4 w-4 text-accent" />
        <p className="flex-1 text-[13px] text-muted">Click any words on the page to change them. Services, team and hours come from your app.</p>
        {msg && <span role="status" className={`text-[13px] ${msg.bad ? "text-bad" : "text-accent"}`}>{msg.text}</span>}
        {dirty && (
          <button type="button" className="btn-ghost px-3 py-1.5 text-sm" disabled={busy} onClick={() => { setSections(original); setDirty(false); setMsg(null); }}>
            Discard
          </button>
        )}
        <button type="button" className="btn-primary px-3 py-1.5 text-sm" disabled={!dirty || busy} onClick={save}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
      {/* A preview: links stay put, so a stray click doesn't leave the editor. */}
      <div
        className="max-h-[75vh] overflow-y-auto"
        onClickCapture={(e) => {
          if ((e.target as HTMLElement).closest("a")) e.preventDefault();
        }}
      >
        <SiteView
          bp={bp}
          sections={sections}
          catalog={catalog}
          photos={photos}
          bookHref={bookHref}
          contact={site.contact ? noContact : null}
          currency={currency}
          code={code}
          capture={capture}
          {...(page ? { chrome: page.chrome ?? "standard", pageId: page.id } : {})}
          edit={(id, key, value) => {
            setSections((x) => setSectionText(x, id, key, value));
            setDirty(true);
            setMsg(null);
          }}
        />
      </div>
    </div>
  );
}
