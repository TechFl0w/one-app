"use client";

import { useState } from "react";

/** The box for a new comment, next to where the owner clicked. ⌘/Ctrl+Enter adds it, Escape cancels. */
export function CommentBox({ at, label, onAdd, onCancel }: { at: { x: number; y: number; width: number }; label: string; onAdd: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState("");
  const left = Math.max(8, Math.min(at.x - 12, at.width - 300));
  return (
    <div data-comment-ui className="absolute z-50 w-[288px] rounded-card border border-line bg-card p-3 text-ink shadow-pop" style={{ left, top: at.y + 14 }}>
      <p className="mb-2 truncate text-xs text-muted">{label}</p>
      <textarea
        autoFocus
        className="input min-h-[72px] resize-none text-sm"
        placeholder="What should change here?"
        value={text}
        maxLength={1000}
        aria-label="Comment"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel();
          else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            onAdd(text);
          }
        }}
      />
      <div className="mt-2 flex justify-end gap-2">
        <button type="button" className="btn-ghost px-3 py-1 text-[13px]" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn-primary px-3 py-1 text-[13px]" disabled={!text.trim()} onClick={() => onAdd(text)}>Add comment</button>
      </div>
    </div>
  );
}
