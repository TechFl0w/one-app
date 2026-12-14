import type { SVGProps } from "react";

/**
 * Tailor Waves' everyday icons, drawn as sewing tools (the approved "Icons and controls" design).
 * Same 24px grid, 2px stroke and props as lucide icons, so they drop in where a lucide icon was.
 * The words beside them stay plain ("Edit", "Undo", "Settings"), so nobody has to guess.
 */
type IconProps = SVGProps<SVGSVGElement> & { size?: number | string };

function Svg({ size = 24, strokeWidth = 2, children, ...rest }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...rest}
    >
      {children}
    </svg>
  );
}

/** Edit: a needle and thread, in place of the pencil. */
export function Needle(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 19.5 14.6 9.9" />
      <ellipse cx="16.6" cy="7.9" rx="2.4" ry="1.3" transform="rotate(-45 16.6 7.9)" />
      <path d="M17.8 6.6C21 4.5 22.5 9 19.5 11.5S15 15 17 20" strokeWidth={0.75 * Number(props.strokeWidth ?? 2)} />
    </Svg>
  );
}

/** Undo: an arrow that unpicks its own stitches. */
export function Unpick(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9 4 4 9l5 5" />
      <path d="M4 9h10a6 6 0 0 1 0 12h-4" strokeDasharray="2.6 2.4" />
    </Svg>
  );
}

/** Saved, done: a stitched tick. */
export function StitchedTick(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 12.5 9.5 18 20 6.5" strokeDasharray="3.2 2.4" />
    </Svg>
  );
}

/** Pin to top: a sewing pin. */
export function SewingPin(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M13.5 10.5 4 20" />
      <circle cx="16.5" cy="7.5" r="3.5" fill="currentColor" />
    </Svg>
  );
}

/** Settings: a spool of thread. */
export function Spool(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6 3h12M6 21h12M8 3v18M16 3v18" />
      <path d="M8 8.5h8M8 12h8M8 15.5h8" strokeWidth={0.75 * Number(props.strokeWidth ?? 2)} />
    </Svg>
  );
}

/** Reports, analytics: a tape measure. */
export function TapeMeasure(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="9" cy="9" r="6" />
      <circle cx="9" cy="9" r="1.8" />
      <path d="M9 15h12" />
      <path d="M13 15v2.5M16 15v1.8M19 15v2.5" strokeWidth={0.75 * Number(props.strokeWidth ?? 2)} />
    </Svg>
  );
}

/** Templates: a paper pattern piece. */
export function PatternPiece(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 3 3 6l2 4 2-1v12h10V9l2 1 2-4-5-3c-1 2-7 2-8 0Z" strokeDasharray="2.5 2" />
    </Svg>
  );
}

/** Booking page: a sewing button, for what customers press. */
export function SewingButton(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="9.5" cy="9.5" r="1" fill="currentColor" />
      <circle cx="14.5" cy="9.5" r="1" fill="currentColor" />
      <circle cx="9.5" cy="14.5" r="1" fill="currentColor" />
      <circle cx="14.5" cy="14.5" r="1" fill="currentColor" />
    </Svg>
  );
}
