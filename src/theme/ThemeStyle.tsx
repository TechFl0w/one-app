"use client";

import { useEdit } from "@/components/edit/EditProvider";
import { themeCss, themeFontsHref } from "./theme";

/** Applies the business's theme (from the live, possibly draft, blueprint) to the whole app, in light and dark. */
export function ThemeStyle() {
  const { blueprint } = useEdit();
  const css = themeCss(blueprint.theme);
  const href = themeFontsHref(blueprint.theme);
  if (!css && !href) return null;
  return (
    <>
      {href && <link rel="stylesheet" href={href} />}
      {css && <style>{css}</style>}
    </>
  );
}
