/** Card wrapper every block renders in. */
export function BlockFrame({
  title,
  action,
  children,
  bodyClassName = "",
}: {
  title?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  bodyClassName?: string;
}) {
  return (
    <section className="card flex h-full min-h-0 flex-col overflow-hidden">
      {(title || action) && (
        <header className="flex min-h-[46px] shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          {title && <h2 className="truncate text-sm font-semibold">{title}</h2>}
          {action}
        </header>
      )}
      <div className={`flex min-h-0 flex-1 flex-col ${bodyClassName}`}>{children}</div>
    </section>
  );
}
