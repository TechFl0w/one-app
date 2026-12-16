/** A site address with nothing to show: no such site, or its owner hasn't published it yet. */
export default function SiteNotFound() {
  return (
    <main className="flex min-h-[70vh] flex-col items-center justify-center gap-2 p-6 text-center">
      <h1 className="text-[20px] font-semibold tracking-[-0.01em]">This website isn’t open yet</h1>
      <p className="max-w-md text-sm text-muted">Either the address is wrong or the business hasn’t published its website. If it’s yours, open Website in Tailor Waves and press Publish.</p>
    </main>
  );
}
