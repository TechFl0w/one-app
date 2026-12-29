"use client";

import { useEffect, useRef, useState } from "react";
import { MessageSquarePlus, MoreHorizontal } from "lucide-react";
import { Needle } from "@/components/brand/SewingIcons";
import { useEdit } from "@/components/edit/EditProvider";

/**
 * The "⋯" menu at the top right of an app page: comment on the page or change its layout.
 * These change the page itself, not the quote, client or job on it, so they sit out of the way
 * where they can't be mistaken for editing the record.
 */
export function PageMoreMenu({ commenting, onComment }: { commenting: boolean; onComment: () => void }) {
  const { editing, start, canChangeSetup } = useEdit();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  if (editing || !canChangeSetup) return null;
  const pick = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div ref={box} className="relative shrink-0">
      <button type="button" className="btn-ghost px-2" aria-label="Page options" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-30 mt-1 w-60 rounded-md border border-line bg-card p-1 shadow-lg">
          <button type="button" role="menuitem" className="flex w-full items-start gap-2.5 rounded px-2.5 py-2 text-left text-[13px] hover:bg-rail" onClick={pick(onComment)}>
            <MessageSquarePlus className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
            <span>
              <span className="block font-medium">{commenting ? "Stop commenting" : "Comment on this page"}</span>
              <span className="block text-[12px] text-muted">Point at something and say what to change</span>
            </span>
          </button>
          <button type="button" role="menuitem" className="flex w-full items-start gap-2.5 rounded px-2.5 py-2 text-left text-[13px] hover:bg-rail" onClick={pick(start)}>
            <Needle className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
            <span>
              <span className="block font-medium">Edit page layout</span>
              <span className="block text-[12px] text-muted">Move, add or remove blocks on this page</span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
