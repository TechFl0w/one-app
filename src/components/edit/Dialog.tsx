"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";

/** Native <dialog> modal (focus trap + Esc for free), styled as a card. */
export function Dialog({
  open,
  onClose,
  title,
  children,
  side = false,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  /** Slide-over panel on the right instead of a centered modal. */
  side?: boolean;
  /** sm: a question to confirm; md: most dialogs; lg: record forms (fields side by side). */
  size?: "sm" | "md" | "lg";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={`bg-card p-0 text-ink shadow-pop backdrop:bg-black/40 ${
        side
          ? "m-0 ml-auto h-full max-h-none w-full max-w-lg border-l border-line"
          : `m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] ${size === "sm" ? "max-w-md" : size === "lg" ? "max-w-3xl" : "max-w-xl"} rounded-[12px] border border-line`
      }`}
    >
      {open && (
        // Header stays put and only the body scrolls, so a form's buttons can stay in view.
        <div className={`flex flex-col ${side ? "h-full" : "max-h-[calc(100dvh-2rem)]"}`}>
          <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
            <h2 className="text-[15px] font-semibold">{title}</h2>
            <button type="button" onClick={onClose} className="-mr-1.5 rounded-md p-1.5 text-muted hover:bg-ground hover:text-ink" aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        </div>
      )}
    </dialog>
  );
}
