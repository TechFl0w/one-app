/** Light / dark for the app itself. Each person picks per device; "system" follows the OS. */
export type ThemeMode = "light" | "dark" | "system";
export const THEME_MODE_KEY = "one-theme";

/**
 * Customer-facing pages (the business's website, booking pages, shared documents, customer portals) keep the
 * business's own light look whatever the owner picked for their app.
 */
export const PUBLIC_PREFIXES = ["/s/", "/book/", "/d/", "/c/", "/paid"];

export const isDark = (mode: ThemeMode, systemDark: boolean) => mode === "dark" || (mode === "system" && systemDark);

/** Runs before first paint (inline in <head>) so the page never flashes the wrong theme. */
export const themeModeScript = `(function(){try{var p=location.pathname;if(${JSON.stringify(PUBLIC_PREFIXES)}.some(function(x){return p.indexOf(x)===0}))return;var m=localStorage.getItem(${JSON.stringify(THEME_MODE_KEY)})||"system";var d=m==="dark"||(m==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);if(d)document.documentElement.classList.add("dark")}catch(e){}})()`;

export function readThemeMode(): ThemeMode {
  try {
    const v = localStorage.getItem(THEME_MODE_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

const modeListeners = new Set<() => void>();
export const subscribeThemeMode = (cb: () => void) => {
  modeListeners.add(cb);
  return () => void modeListeners.delete(cb);
};

export function applyThemeMode(mode: ThemeMode) {
  try {
    if (mode === "system") localStorage.removeItem(THEME_MODE_KEY);
    else localStorage.setItem(THEME_MODE_KEY, mode);
  } catch {}
  document.documentElement.classList.toggle("dark", isDark(mode, matchMedia("(prefers-color-scheme: dark)").matches));
  modeListeners.forEach((l) => l());
}

