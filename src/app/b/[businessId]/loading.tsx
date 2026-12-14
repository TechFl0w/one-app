import { StitchLoader } from "@/components/brand/Brand";

/**
 * Shown while a page of the owner's app loads. Under Tailor Waves' own look the coral stitches
 * sew along a strip of teal cloth; a business with its own colours sees a plain line.
 */
export default function Loading() {
  return (
    <div role="status" className="mx-auto mt-16 flex w-full max-w-[260px] flex-col items-center gap-3 text-sm text-muted">
      <span className="tw-cloth-only w-full">
        <StitchLoader />
      </span>
      <span className="tw-cloth-only">Stitching your page together…</span>
      <span className="tw-plain-only">Loading…</span>
    </div>
  );
}
