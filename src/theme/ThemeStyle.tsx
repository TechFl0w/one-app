"use client";

import { useEdit } from "@/components/edit/EditProvider";
import { tailorLook, themeCss, themeFontsHref } from "./theme";

/**
 * Applies the business's theme (from the live, possibly draft, blueprint) to the whole app, in light
 * and dark, and marks the page as wearing Tailor Waves' fabric while the business keeps its look.
 */
export function ThemeStyle() {
  const { blueprint } = useEdit();
  const css = themeCss(blueprint.theme);
  const href = themeFontsHref(blueprint.theme);
  const cloth = tailorLook(blueprint.theme);
  if (!css && !href && !cloth) return null;
  return (
    <>
      {href && <link rel="stylesheet" href={href} />}
      {css && <style>{css}</style>}
      {/* Turns on the fabric buttons, tick boxes and stitches (globals.css, "Fabric in the app"). */}
      {cloth && <i id="tw-cloth" hidden />}
    </>
  );
}
