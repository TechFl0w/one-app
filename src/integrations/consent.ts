import type { Table } from "@/schema/blueprint";

/** A tick box about marketing ("OK to email offers", "Newsletter"), not any consent (photo consent isn't). */
const CONSENT = /marketing|newsletter|mailing.?list|promotion|\boffers\b/i;

/** The table's "agreed to marketing" tick box, if it has one. */
export const marketingConsentField = (t: Table | undefined): string | undefined =>
  t?.fields.find((f) => f.type === "checkbox" && (CONSENT.test(f.label) || CONSENT.test(f.id)))?.id;

/**
 * What a public form's "Send me news and offers" tick writes: true when ticked, nothing when not.
 * Never false — not ticking it on a later booking mustn't unsubscribe someone who agreed before.
 */
export function optInValues(t: Table | undefined, ticked: boolean): Record<string, true> {
  const f = ticked ? marketingConsentField(t) : undefined;
  return f ? { [f]: true } : {};
}
