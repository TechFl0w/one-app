"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Plus, Trash2 } from "lucide-react";
import { useEditOptional } from "@/components/edit/editContext";
import { Dialog } from "@/components/edit/Dialog";
import { blankPage, withoutLinksTo } from "@/engine/sitePages";
import { shortPageName } from "@/engine/siteNames";
import type { Blueprint, Site, SitePage } from "@/schema/blueprint";

/** Opens a page of the Website screen (keeps the rest of the address). */
function useOpenPage() {
  const router = useRouter();
  return (id: string) => {
    const u = new URL(window.location.href);
    if (id) u.searchParams.set("page", id);
    else u.searchParams.delete("page");
    router.push(`${u.pathname}${u.search}`);
  };
}

/** "+ New page": a page of the website (about a service, your work, prices…), in the top menu if the owner wants it there. */
export function NewSitePage({ bp, landingHref }: { /** The website as it's being edited (the draft's when one is open). */ bp: Blueprint; landingHref: string }) {
  const edit = useEditOptional();
  const open = useOpenPage();
  const [showing, setShowing] = useState(false);
  const [title, setTitle] = useState("");
  const [menu, setMenu] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!edit) return null;
  const make = async () => {
    if (!title.trim()) return setErr("Give the page a name.");
    setBusy(true);
    setErr(null);
    const page = blankPage(bp, title.trim(), menu);
    const e = await edit.applyNow([{ op: "putSitePage", page }], `New page ${page.title}`);
    setBusy(false);
    if (e) return setErr(e);
    setShowing(false);
    setTitle("");
    open(page.id);
  };
  return (
    <>
      <button type="button" onClick={() => setShowing(true)} className="mt-2 inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm text-accent hover:bg-accent-tint">
        <Plus className="h-3.5 w-3.5" aria-hidden /> New page
      </button>
      <Dialog open={showing} onClose={() => setShowing(false)} title="New page" size="sm">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void make(); }}>
          <div>
            <label className="label" htmlFor="new-page-title">Name</label>
            <input id="new-page-title" className="input" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Panel upgrades, Our work, Prices…" autoFocus />
            <p className="mt-1 text-xs text-muted">To make a page about one service or project, use “Make a page for this” under its card instead: the page starts with its words and photo.</p>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={menu} onChange={(e) => setMenu(e.target.checked)} /> Show it in the top menu
          </label>
          {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
          <div className="flex items-center justify-between gap-2">
            <Link href={landingHref} className="text-[13px] text-muted hover:text-ink hover:underline">A page for an ad or offer instead</Link>
            <span className="flex gap-2">
              <button type="button" className="btn-ghost" onClick={() => setShowing(false)}>Cancel</button>
              <button className="btn-primary" disabled={busy}>{busy ? "Making…" : "Make page"}</button>
            </span>
          </div>
        </form>
      </Dialog>
    </>
  );
}

/** A page's place in the top menu, and deleting it (its links on other pages go with it). */
export function SitePageMenu({ site, page }: { site: Site; page: SitePage }) {
  const edit = useEditOptional();
  const open = useOpenPage();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [removing, setRemoving] = useState(false);
  const [label, setLabel] = useState(page.menu ?? shortPageName(page.title, page.slug).slice(0, 30));
  if (!edit) return null;
  const put = async (menu: string | undefined, say: string) => {
    setBusy(true);
    setMsg(null);
    const next: SitePage = { ...page };
    if (menu) next.menu = menu.slice(0, 30);
    else delete next.menu;
    const e = await edit.applyNow([{ op: "putSitePage", page: next }], menu ? `Show ${page.title} in the menu` : `Take ${page.title} out of the menu`);
    setBusy(false);
    setMsg(e ? { text: e, bad: true } : { text: say });
  };
  const remove = async () => {
    setBusy(true);
    const { draft: _d, ...content } = site;
    const pages = (site.pages ?? []).filter((p) => p.id !== page.id).map((p) => ({ ...p, sections: withoutLinksTo(p.sections, page.id) }));
    const { pages: _all, ...rest } = content;
    const next = { ...rest, sections: withoutLinksTo(site.sections, page.id), ...(pages.length ? { pages } : {}) };
    const e = await edit.applyNow([{ op: "setSite", site: next }], `Delete page ${page.title}`);
    setBusy(false);
    setRemoving(false);
    if (e) return setMsg({ text: e, bad: true });
    open("");
  };
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-line bg-card px-3 py-2 text-[13px]">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={!!page.menu} disabled={busy} onChange={(e) => void put(e.target.checked ? label.trim() || shortPageName(page.title, page.slug) : undefined, e.target.checked ? "It’s in the top menu." : "It’s out of the menu.")} />
        In the top menu
      </label>
      {page.menu && (
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (label.trim()) void put(label.trim(), "Menu name saved."); }}>
          <span className="text-muted">as</span>
          <input className="input w-40 py-1 text-[13px]" maxLength={30} value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Name in the menu" />
          {label.trim() && label.trim() !== page.menu && <button className="btn-ghost px-2 py-1 text-xs" disabled={busy}>Save</button>}
        </form>
      )}
      {msg && <span role="status" className={msg.bad ? "text-bad" : "text-accent"}>{msg.text}</span>}
      <button type="button" className="ml-auto inline-flex items-center gap-1 text-muted hover:text-bad" onClick={() => setRemoving(true)}>
        <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete page
      </button>
      <Dialog open={removing} onClose={() => setRemoving(false)} title="Delete this page?" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-muted">Cards and menus that link to it stop linking. You can undo this from the change history.</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => setRemoving(false)}>Cancel</button>
            <button type="button" className="btn bg-bad text-on-accent hover:opacity-90" disabled={busy} onClick={() => void remove()}>Delete</button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
