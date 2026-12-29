import { sanitizeTokens } from "@bizsnap/ui";

const LIGHT_TEXT = "oklch(0.985 0 0)";
const DARK_TEXT = "oklch(0.205 0 0)";

/** The lightness (0–1) of a colour the tenant set, for the text on it; undefined when it cannot tell. */
export function lightnessOf(color: string): number | undefined {
  const c = color.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})([0-9a-f]{2})?$/.exec(c)?.[1];
  let rgb: number[] | undefined;
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((h) => h + h).join("") : hex;
    rgb = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  }
  const fn = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(c);
  if (fn) rgb = [fn[1], fn[2], fn[3]].map((v) => Number(v) / 255);
  if (rgb) {
    // Relative luminance (WCAG), then its perceptual lightness, comparable with OKLCH's L.
    const [r, g, b] = rgb.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return Math.cbrt(0.2126 * r + 0.7152 * g + 0.0722 * b);
  }
  const ok = /^oklch\(\s*([\d.]+)(%?)/.exec(c);
  if (ok) return Number(ok[1]) / (ok[2] ? 100 : 1);
  return undefined;
}

/**
 * The tokens the Shell overrides for itself and every app: the tenant's brand colour (with text that stays
 * readable on it), and the user's density and text size. Only valid values pass (sanitizeTokens).
 */
export function shellTokens(o: { brandColor?: string | undefined; density?: string | undefined; fontScale?: number | undefined }): Record<string, string> {
  const raw: Record<string, string> = {};
  if (o.brandColor) {
    raw["--primary"] = o.brandColor;
    raw["--ring"] = o.brandColor;
    raw["--primary-foreground"] = (lightnessOf(o.brandColor) ?? 0) > 0.7 ? DARK_TEXT : LIGHT_TEXT;
  }
  if (o.density) raw["--bs-density"] = o.density;
  if (o.fontScale !== undefined && o.fontScale !== 1) raw["--bs-font-scale"] = String(o.fontScale);
  const tokens = sanitizeTokens(raw) as Record<string, string>;
  // Text for a colour that did not pass would be for nothing.
  if (!tokens["--primary"]) delete tokens["--primary-foreground"];
  return tokens;
}
