"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * A word, line or paragraph of the website the owner can click and type over. Plain text only;
 * Enter finishes a single line, Escape puts it back. The DOM holds the text while it's being
 * typed (React doesn't re-render it under the cursor); it's handed over on blur.
 */
export function EditableText({ value, placeholder, multiline, onSave, className = "" }: { value: string; placeholder: string; multiline?: boolean; onSave: (v: string) => void; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && document.activeElement !== el && el.innerText !== value) el.innerText = value;
  }, [value]);
  return (
    <span
      ref={ref}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      role="textbox"
      aria-label={placeholder}
      aria-multiline={multiline || undefined}
      data-placeholder={placeholder}
      spellCheck
      className={`${className} cursor-text rounded-sm outline-dashed outline-1 outline-offset-4 outline-[color-mix(in_srgb,currentColor_40%,transparent)] hover:outline-[color-mix(in_srgb,currentColor_70%,transparent)] focus:outline-2 focus:outline-solid empty:before:opacity-50 empty:before:content-[attr(data-placeholder)] ${multiline ? "whitespace-pre-line" : ""}`}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.currentTarget.innerText = value;
          e.currentTarget.blur();
        } else if (e.key === "Enter" && !multiline) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        const v = e.currentTarget.innerText;
        if (v !== value) onSave(v);
      }}
    />
  );
}
