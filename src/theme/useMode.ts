"use client";

import { useSyncExternalStore } from "react";
import { readThemeMode, subscribeThemeMode, type ThemeMode } from "./mode";

/** The person's light / dark choice on this device (re-renders when it changes). */
export const useThemeMode = () => useSyncExternalStore(subscribeThemeMode, readThemeMode, () => "system" as ThemeMode);

const subscribeDark = (cb: () => void) => {
  const o = new MutationObserver(cb);
  o.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => o.disconnect();
};
/** Whether the app is showing dark right now (for things drawn outside our CSS, like sandbox frames). */
export const useDarkMode = () => useSyncExternalStore(subscribeDark, () => document.documentElement.classList.contains("dark"), () => false);
