/** Headings and paragraphs for the legal pages, in the Ledger type scale. */
export function H1({ children }: { children: React.ReactNode }) {
  return <h1 className="pt-2 text-[22px] font-semibold tracking-[-0.02em]">{children}</h1>;
}
export function H2({ children, id }: { children: React.ReactNode; id?: string }) {
  return <h2 id={id} className="scroll-mt-6 pt-4 text-base font-semibold">{children}</h2>;
}
export function P({ children }: { children: React.ReactNode }) {
  return <p className="text-ink">{children}</p>;
}
export function List({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5">
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  );
}
