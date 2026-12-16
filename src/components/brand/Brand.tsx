import { useId } from "react";
import { BRAND, fabricDefs, markSvg } from "@/brand/mark";
import { pinkedPath, stitchPath, type Wave } from "@/brand/fabric";

/** The Tailor Waves mark (the simple version below 40px). Decorative unless given a label. */
export function BrandMark({ size = 28, label, className = "" }: { size?: number; label?: string; className?: string }) {
  // Each mark gets its own pattern ids: with two marks on a page (the sidebar's and the hidden
  // mobile header's), shared ids made the visible one point at the hidden one's cloth and lose it.
  const ids = `twm${useId().replace(/[^A-Za-z0-9]/g, "")}`;
  return (
    <span
      className={`inline-block shrink-0 leading-none [&>svg]:block ${className}`}
      style={{ width: size, height: size }}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      dangerouslySetInnerHTML={{ __html: markSvg(size, ids) }}
    />
  );
}

/**
 * The mark where it sits on the teal fabric (the assistant's header, the landing page's banner): a
 * coral running stitch around it, so its own twill doesn't blur into the cloth behind it.
 */
export function StitchedMark({ size = 28, label, className = "" }: { size?: number; label?: string; className?: string }) {
  const pad = Math.max(3, Math.round(size / 9));
  const outer = size + pad * 2;
  const rx = (size * 14) / 64 + pad;
  return (
    <span className={`relative inline-block shrink-0 ${className}`} style={{ width: outer, height: outer, padding: pad }}>
      <BrandMark size={size} label={label} className="drop-shadow-[0_1px_1px_rgb(0_0_0/0.25)]" />
      <svg aria-hidden className="pointer-events-none absolute inset-0" width={outer} height={outer}>
        <rect x="0.75" y="0.75" width={outer - 1.5} height={outer - 1.5} rx={rx} fill="none" stroke={BRAND.thread} strokeWidth="1.5" strokeDasharray="3 2.5" />
      </svg>
    </span>
  );
}

/** "Tailor" in Inter Tight, "Waves" in Instrument Serif italic: always both, never another font. */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`font-display font-semibold tracking-[-0.03em] whitespace-nowrap ${className}`}>
      Tailor <span className="font-serif text-[1.08em] font-normal italic tracking-normal">Waves</span>
    </span>
  );
}

/** Mark and wordmark side by side. */
export function Logo({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`} style={{ fontSize: Math.round(size * 0.6) }}>
      <BrandMark size={size} />
      <Wordmark />
    </span>
  );
}

const STRIP: Wave = { width: 400, base: 6.5, amp: 2, waves: 1, phase: 0.6 };

/**
 * Teal twill with a strip of sand sewn along the bottom: the welcome banner. The strip keeps its
 * height however tall the banner grows, so leave about 32px of padding at the bottom. Text on it is
 * light; buttons on it turn sand (`on-fabric`), so nothing teal sits on teal.
 */
export function FabricBanner({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const p = "twb";
  const seam = pinkedPath(STRIP, { step: 1.6, tooth: 1.2, bottom: 20 });
  // The twill at about twice the mark's weave, so it reads as cloth at banner size.
  const twill = fabricDefs(p).replace('patternTransform="rotate(-38)"', 'patternTransform="rotate(-38) scale(2)"');
  return (
    <section className={`on-fabric relative overflow-hidden rounded-card text-on-fabric ${className}`}>
      <svg aria-hidden className="absolute inset-0 h-full w-full">
        <defs dangerouslySetInnerHTML={{ __html: twill }} />
        <rect width="100%" height="100%" fill={`url(#${p}t)`} />
      </svg>
      <svg aria-hidden className="absolute inset-x-0 bottom-0 h-8 w-full" viewBox="0 0 400 16" preserveAspectRatio="none">
        <defs dangerouslySetInnerHTML={{ __html: fabricDefs(`${p}x`) }} />
        <path d={seam} fill="#000" opacity="0.3" transform="translate(0 0.6)" />
        <path d={seam} fill={`url(#${p}xs)`} />
        <path d={stitchPath(STRIP, { offset: 2.8, dash: 2.5, gap: 1.75 })} stroke={BRAND.teal} strokeWidth="1.2" vectorEffect="non-scaling-stroke" fill="none" />
        <path d={stitchPath(STRIP, { offset: -2.4, dash: 2.5, gap: 1.75 })} stroke={BRAND.thread} strokeWidth="1.2" vectorEffect="non-scaling-stroke" fill="none" />
      </svg>
      <div className="relative h-full">{children}</div>
    </section>
  );
}

const LOADER: Wave = { width: 240, base: 13, amp: 3.2, waves: 1.5, phase: 0.4 };

/** "Stitching your system…": coral stitches sew along the teal edge (still for reduced motion). */
export function StitchLoader({ className = "" }: { className?: string }) {
  const p = "twl";
  return (
    <svg aria-hidden className={`block h-[34px] w-full ${className}`} viewBox="0 0 240 34" preserveAspectRatio="none">
      <defs dangerouslySetInnerHTML={{ __html: fabricDefs(p) }} />
      <defs>
        <clipPath id={`${p}sew`}>
          <rect className="tw-sew" width="240" height="34" />
        </clipPath>
      </defs>
      <path d={pinkedPath(LOADER, { step: 3, tooth: 2.4, bottom: -2 })} fill={`url(#${p}t)`} />
      <g clipPath={`url(#${p}sew)`}>
        <path d={stitchPath(LOADER, { offset: -4, dash: 6, gap: 4 })} stroke={BRAND.thread} strokeWidth="1.6" strokeLinecap="round" fill="none" />
      </g>
    </svg>
  );
}
