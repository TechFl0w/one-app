/**
 * The app always wears Tailor Waves' own look: the fabric buttons, tick boxes and stitches
 * (globals.css, "Fabric in the app"). A business's own colours and fonts (its theme) style only
 * its website and booking page, so they're not applied here.
 */
export function ThemeStyle() {
  return <i id="tw-cloth" hidden />;
}
