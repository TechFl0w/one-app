import { Eye } from "lucide-react";

/**
 * The strip on top of a hidden website's preview, so nobody mistakes it for the published site.
 * The owner's own preview passes its actions (share link, Publish) as children.
 */
export function SitePreviewBar({ children, note }: { children?: React.ReactNode; note?: string }) {
  return (
    <div role="status" className="relative z-50 border-b border-line bg-sand text-ink">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-sm">
        <p className="flex min-w-0 flex-1 items-center gap-2">
          <Eye className="h-4 w-4 shrink-0" aria-hidden />
          <span>
            <span className="font-semibold">Preview, not published yet.</span>{" "}
            <span className="text-muted">{note ?? "Only people with this link can see this website."}</span>
          </span>
        </p>
        {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
      </div>
    </div>
  );
}
