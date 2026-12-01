import type { ComponentProps } from "react";
import type { ClerkProvider } from "@clerk/nextjs";

type Appearance = NonNullable<ComponentProps<typeof ClerkProvider>["appearance"]>;

/**
 * Clerk's screens in the Ledger palette. Clerk works out hover, focus and text shades from these
 * colours itself, so they must be real colour values: CSS variables (var(--accent)) leave its
 * buttons and links blank. Values mirror the light and dark tokens in src/app/globals.css.
 */
const LIGHT = { primary: "#17694f", onPrimary: "#ffffff", fg: "#18191a", muted: "#6a6862", card: "#ffffff", input: "#ffffff", border: "#e7e5df", danger: "#b4352a", ok: "#17694f" };
const DARK = { primary: "#4fb98e", onPrimary: "#07130e", fg: "#e9eae6", muted: "#9a9e98", card: "#171a18", input: "#111312", border: "#282c29", danger: "#ef7d70", ok: "#4fb98e" };

export function clerkAppearance(dark = false): Appearance {
  const c = dark ? DARK : LIGHT;
  return {
    variables: {
      colorPrimary: c.primary,
      colorPrimaryForeground: c.onPrimary,
      colorForeground: c.fg,
      colorMutedForeground: c.muted,
      colorNeutral: c.fg,
      colorBackground: c.card,
      colorInput: c.input,
      colorInputForeground: c.fg,
      colorBorder: c.border,
      colorDanger: c.danger,
      colorSuccess: c.ok,
      fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
      borderRadius: "6px",
    },
    elements: {
      formButtonPrimary: "shadow-none font-medium",
    },
  };
}
