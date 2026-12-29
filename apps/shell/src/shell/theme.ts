import { applyTheme as apply, type Theme, type ThemePreference } from "@bizsnap/ui";

/** Where the page's pre-paint script reads the preference (index.html). */
export const THEME_KEY = "bizsnap.theme";

/** Applies a theme to the Shell page, and remembers the preference for the next first paint. */
export function applyShellTheme(pref: ThemePreference, theme: Theme): void {
  apply(theme);
  try {
    localStorage.setItem(THEME_KEY, pref);
  } catch {
    // Storage may be blocked; the theme still applies to this page.
  }
}
