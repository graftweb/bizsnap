import type { ThemePreference } from "../api/types";

export type ThemeMode = "light" | "dark";

/** Where the page's pre-paint script reads the preference (index.html). */
export const THEME_KEY = "bizsnap.theme";

export function systemDark(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
}

export function resolveTheme(pref: ThemePreference, dark = systemDark()): ThemeMode {
  return pref === "system" ? (dark ? "dark" : "light") : pref;
}

/** Applies a mode to the Shell page, and remembers the preference for the next first paint. */
export function applyTheme(pref: ThemePreference, mode: ThemeMode): void {
  const root = document.documentElement;
  root.classList.toggle("dark", mode === "dark");
  root.style.colorScheme = mode;
  try {
    localStorage.setItem(THEME_KEY, pref);
  } catch {
    // Storage may be blocked; the theme still applies to this page.
  }
}
