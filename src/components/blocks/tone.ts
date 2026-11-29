import type { Tone } from "@/schema/blueprint";
import { TONES } from "@/schema/blueprint";

/** Strong colour (text, borders, filled headers) and soft tint (backgrounds) for each tone. */
export const TONE: Record<Tone, { color: string; tint: string }> = {
  accent: { color: "var(--accent)", tint: "var(--accent-tint)" },
  // Tints mix the tone into the theme's card colour, so alerts read on light and dark themes.
  // The text colour mixes towards the theme's ink so it keeps contrast on a dark card.
  red: { color: "color-mix(in srgb, var(--bad) 85%, var(--ink))", tint: "color-mix(in srgb, var(--bad) 12%, var(--card))" },
  amber: { color: "color-mix(in srgb, var(--warn) 80%, var(--ink))", tint: "color-mix(in srgb, var(--warn) 14%, var(--card))" },
  blue: { color: "color-mix(in srgb, var(--info) 85%, var(--ink))", tint: "color-mix(in srgb, var(--info) 12%, var(--card))" },
  // "purple" is kept as a tone name for saved setups, but drawn as slate (the design has no purple).
  purple: { color: "color-mix(in srgb, #56607A 80%, var(--ink))", tint: "color-mix(in srgb, #56607A 14%, var(--card))" },
  neutral: { color: "var(--ink)", tint: "var(--ground)" },
};

export const toneOf = (v: unknown, fallback: Tone = "accent"): Tone => ((TONES as readonly string[]).includes(String(v)) ? (v as Tone) : fallback);

/**
 * Board columns without a colour of their own take these, in order (stages read left to right).
 * Theme tokens (and mixes of them), so they follow light and dark mode.
 */
export const COLUMN_COLORS = [
  "var(--info)",
  "color-mix(in srgb, var(--info) 55%, var(--accent))",
  "var(--warn)",
  "color-mix(in srgb, var(--warn) 55%, var(--bad))",
  "var(--bad)",
  "var(--accent)",
  "color-mix(in srgb, var(--accent) 45%, var(--info))",
  "var(--muted)",
];

/** A colour at low opacity, for column and row backgrounds (alpha as hex, "14" ≈ 8%), mixed into the card colour. */
export const soft = (color: string, alpha = "14") => (color ? `color-mix(in srgb, ${color} ${Math.round((parseInt(alpha, 16) / 255) * 100)}%, var(--card))` : "var(--ground)");
