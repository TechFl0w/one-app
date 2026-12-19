import { ShieldCheck } from "lucide-react";

const TITLE = "Only super admins see this. Shop owners don't.";

/**
 * A small "Super admin" tag beside something shop owners don't see. `compact` is a shield icon only,
 * for tight rows like the settings tabs (the tag would push the row into scrolling).
 */
export function SuperAdminMark({ compact = false, className = "" }: { compact?: boolean; className?: string }) {
  if (compact)
    return (
      <span title={TITLE} className={`ml-1 inline-flex align-[-2px] text-muted ${className}`}>
        <ShieldCheck aria-hidden className="h-3.5 w-3.5" />
        <span className="sr-only">Super admin</span>
      </span>
    );
  return (
    <span title={TITLE} className={`ml-1.5 inline-flex rounded border border-line px-1 align-middle text-[10px] font-medium uppercase leading-[14px] tracking-wide text-muted ${className}`}>
      Super admin
    </span>
  );
}
