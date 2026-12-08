import Link from "next/link";

/** Frame for the sign-in screens: the TailorWaves mark, the form, and a way to look around first. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-4 py-10">
      <Link href="/start" className="flex items-center gap-2 text-sm font-semibold">
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent text-xs font-semibold text-on-accent">T</span>
        TailorWaves
      </Link>
      {children}
      <p className="text-xs text-muted">
        Just looking? <Link href="/demo" className="font-medium text-accent hover:underline">Try the demo salon</Link>
      </p>
    </main>
  );
}
