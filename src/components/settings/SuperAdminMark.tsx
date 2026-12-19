/** A small "Super admin" tag beside something shop owners don't see. */
export function SuperAdminMark({ className = "" }: { className?: string }) {
  return (
    <span title="Only super admins see this. Shop owners don't." className={`ml-1.5 inline-flex rounded border border-line px-1 align-middle text-[10px] font-medium uppercase leading-[14px] tracking-wide text-muted ${className}`}>
      Super admin
    </span>
  );
}
