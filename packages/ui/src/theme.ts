/**
 * Theme state shared by the Shell and Mini Apps. The Shell decides the mode and the tokens it overrides and sends
 * them to apps as Graft's context.theme; an app applies them to its document. Both sides use applyTheme.
 */

export type ThemeMode = "light" | "dark";
export type ThemePreference = ThemeMode | "system";
export type Density = "comfortable" | "compact";

/** What Graft carries as app.context.theme. */
export interface Theme {
  mode: ThemeMode;
  tokens?: Record<string, string>;
}

/** The version of the design tokens this package ships (theme.css's --bs-tokens-version). */
export const TOKENS_VERSION = 1;

/**
 * The tokens the Shell may override at run time (a tenant's brand colour, the user's density and font size).
 * Every other token comes from theme.css, bundled in each app, so an older app is never broken by new values.
 */
export const OVERRIDABLE_TOKENS = [
  "--primary",
  "--primary-foreground",
  "--ring",
  "--accent",
  "--accent-foreground",
  "--radius",
  "--bs-density",
  "--bs-font-scale",
] as const;

export type OverridableToken = (typeof OVERRIDABLE_TOKENS)[number];

const OVERRIDABLE = new Set<string>(OVERRIDABLE_TOKENS);
const MAX_VALUE = 64;

function validValue(name: string, value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_VALUE) return false;
  if (/[;{}<>\\]|\/\*|url\(/i.test(value)) return false;
  if (name === "--bs-density") return value === "comfortable" || value === "compact";
  if (name === "--bs-font-scale") {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0.85 && n <= 1.25;
  }
  if (name === "--radius") return /^(0|\d*\.?\d+(rem|px))$/.test(value);
  return /^(oklch|oklab|rgb|rgba|hsl|hsla|color)\([^()]*\)$|^#[0-9a-f]{3,8}$/i.test(value);
}

/** The overridable tokens of a theme with valid values; everything else is dropped. */
export function sanitizeTokens(tokens: unknown): Partial<Record<OverridableToken, string>> {
  const out: Partial<Record<OverridableToken, string>> = {};
  if (!tokens || typeof tokens !== "object") return out;
  for (const [k, v] of Object.entries(tokens as Record<string, unknown>)) {
    if (OVERRIDABLE.has(k) && validValue(k, v)) out[k as OverridableToken] = v;
  }
  return out;
}

/** The mode a preference means, given whether the system prefers dark. */
export function resolveMode(preference: ThemePreference, systemDark: boolean): ThemeMode {
  return preference === "system" ? (systemDark ? "dark" : "light") : preference;
}

/** Whether the system prefers a dark colour scheme (false where there is no matchMedia). */
export function systemPrefersDark(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
}

/** The part of a document element applyTheme touches; a test can pass a stand-in. */
export interface ThemeRoot {
  classList: { toggle(token: string, force?: boolean): unknown };
  style: { setProperty(name: string, value: string): void; removeProperty(name: string): unknown };
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

/**
 * Applies a theme to a document: the dark class, color-scheme, the data-density attribute and the overridable
 * tokens, after checking them. Without a theme (an app opened outside a host) the system preference decides.
 */
export function applyTheme(theme: Theme | undefined, root: ThemeRoot = document.documentElement): ThemeMode {
  const mode: ThemeMode = theme?.mode === "dark" || theme?.mode === "light" ? theme.mode : systemPrefersDark() ? "dark" : "light";
  root.classList.toggle("dark", mode === "dark");
  root.style.setProperty("color-scheme", mode);
  const tokens = sanitizeTokens(theme?.tokens);
  for (const name of OVERRIDABLE_TOKENS) {
    const value = tokens[name];
    if (name === "--bs-density") {
      if (value) root.setAttribute("data-density", value);
      else root.removeAttribute("data-density");
    }
    if (value) root.style.setProperty(name, value);
    else root.style.removeProperty(name);
  }
  return mode;
}

/** The part of a Graft app syncTheme uses. */
export interface ThemedApp {
  context: { theme?: Theme };
  onContext(fn: (context: { theme?: Theme }) => void): () => void;
}

/** Applies the host's theme now and whenever it changes. Returns the unsubscribe function. */
export function syncTheme(app: ThemedApp, root?: ThemeRoot): () => void {
  applyTheme(app.context.theme, root);
  return app.onContext((c) => applyTheme(c.theme, root));
}

export interface BrandTokens {
  "--primary": string;
  "--primary-foreground": string;
  "--ring": string;
  "--accent": string;
  "--accent-foreground": string;
}

/**
 * The interaction tokens for a tenant's brand colour, given as its OKLCH chroma and hue. Lightness is fixed per
 * mode (0.5 light, 0.68 dark) so text on it keeps its contrast; the chroma is capped at 0.2.
 */
export function brandTokens(brand: { chroma: number; hue: number }, mode: ThemeMode): BrandTokens {
  const c = Math.min(Math.max(brand.chroma, 0), 0.2);
  const h = ((brand.hue % 360) + 360) % 360;
  const f = (n: number) => String(Math.round(n * 1000) / 1000);
  if (mode === "light") {
    return {
      "--primary": "oklch(0.5 " + f(c) + " " + f(h) + ")",
      "--primary-foreground": "oklch(0.99 0 0)",
      "--ring": "oklch(0.5 " + f(c) + " " + f(h) + " / 50%)",
      "--accent": "oklch(0.96 " + f(c * 0.1) + " " + f(h) + ")",
      "--accent-foreground": "oklch(0.30 " + f(c * 0.4) + " " + f(h) + ")",
    };
  }
  return {
    "--primary": "oklch(0.68 " + f(c * 0.85) + " " + f(h) + ")",
    "--primary-foreground": "oklch(0.16 0.01 265)",
    "--ring": "oklch(0.68 " + f(c * 0.85) + " " + f(h) + " / 55%)",
    "--accent": "oklch(0.28 " + f(c * 0.2) + " " + f(h) + ")",
    "--accent-foreground": "oklch(0.92 " + f(c * 0.15) + " " + f(h) + ")",
  };
}
