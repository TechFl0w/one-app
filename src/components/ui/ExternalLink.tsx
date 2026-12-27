"use client";

/** A link to another site, opened in a new tab. Stops the click so a clickable table row doesn't open the record too. */
export function ExternalLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      title={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="font-medium text-accent underline underline-offset-2 transition-colors hover:text-ink"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {label}
    </a>
  );
}
