"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye } from "lucide-react";
import { publishPreviewedDraft } from "@/app/b/[businessId]/website/actions";

/**
 * Under an assistant reply that changed a published website: the change waits in the preview.
 * Open preview shows the whole website as it will be; Publish (the owner's own press) puts every
 * waiting change live in one go. Pressing it is the owner's confirmation; the assistant can't.
 */
export function SitePreviewCard({ businessId }: { businessId: string }) {
  const router = useRouter();
  const [state, setState] = useState<{ busy?: boolean; done?: boolean; msg?: string }>({});
  const publish = async () => {
    setState({ busy: true });
    const r: { ok?: boolean; message?: string } = await publishPreviewedDraft(businessId).catch(() => ({ message: "Couldn’t publish. Try again." }));
    if (r.ok) {
      setState({ done: true });
      router.refresh();
    } else setState({ msg: r.message === "There's no draft to publish." ? "Nothing is waiting: the website already shows these changes." : (r.message ?? "Couldn’t publish.") });
  };
  return (
    <div className="rounded-lg border border-line bg-card p-3 text-sm" data-site-preview-card>
      <p className="mb-1 text-[13px] font-semibold">Website changes are waiting in the preview</p>
      <p className="mb-3 text-[13px] text-muted">{state.done ? "Published. Visitors see the changes now." : "Visitors don’t see them yet. Open the preview to check every page, then publish."}</p>
      {!state.done && (
        <div className="flex flex-wrap items-center gap-2">
          <a className="btn-ghost inline-flex items-center gap-1 px-3 py-1 text-[13px]" href={`/site-preview/${businessId}?full=1`} target="_blank" rel="noopener noreferrer">
            <Eye className="h-3.5 w-3.5" /> Open preview
          </a>
          <button type="button" className="btn-primary px-3 py-1 text-[13px]" disabled={state.busy} onClick={publish}>
            {state.busy ? "Publishing…" : "Publish"}
          </button>
        </div>
      )}
      {state.msg && <p className="mt-2 text-[13px] text-muted">{state.msg}</p>}
    </div>
  );
}
