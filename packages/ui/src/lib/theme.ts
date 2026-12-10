// Light (the default), dark, or follow the device. The choice is kept on this device only (no account needed).
// Each app's index.html loads /theme-boot.js (public/) before the app, so the page never flashes the
// wrong theme. That file repeats readThemePreference + applyTheme in plain JS: keep the two in sync.
import * as React from "react";

export type ThemePreference = "system" | "light" | "dark";
export const THEME_STORAGE_KEY = "hc-theme";

const media = () =>
  typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

export function readThemePreference(): ThemePreference {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    return v === "dark" || v === "system" ? v : "light";
  } catch {
    return "light";
  }
}

export function resolveTheme(pref: ThemePreference): "light" | "dark" {
  if (pref === "system") return media()?.matches ? "dark" : "light";
  return pref;
}

export function applyTheme(pref: ThemePreference) {
  const dark = resolveTheme(pref) === "dark";
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  // Browser UI colour (address bar on Android) follows the page background
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0D161F" : "#0F2A44");
}

const listeners = new Set<() => void>();

export function setThemePreference(pref: ThemePreference) {
  try {
    if (pref === "light") localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, pref);
  } catch {
    // Private mode: the choice lasts until the tab closes
  }
  applyTheme(pref);
  listeners.forEach((l) => l());
}

/** Current preference and a setter. Follows the device while the preference is "system". */
export function useTheme() {
  const [pref, setPref] = React.useState<ThemePreference>(readThemePreference);
  React.useEffect(() => {
    const sync = () => setPref(readThemePreference());
    listeners.add(sync);
    const mq = media();
    const onDevice = () => {
      if (readThemePreference() === "system") applyTheme("system");
    };
    mq?.addEventListener("change", onDevice);
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY) {
        applyTheme(readThemePreference());
        sync();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(sync);
      mq?.removeEventListener("change", onDevice);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return { preference: pref, resolved: resolveTheme(pref), setPreference: setThemePreference };
}
