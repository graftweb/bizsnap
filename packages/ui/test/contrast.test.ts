import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { brandTokens } from "@bizsnap/ui";

// WCAG 2.2 contrast of the token pairs theme.css defines, in both modes.

const css = readFileSync(new URL("../css/theme.css", import.meta.url), "utf8");

function block(selector: string): Record<string, string> {
  const m = new RegExp("^" + selector.replace(".", "\\.") + " \\{([\\s\\S]*?)^\\}", "m").exec(css);
  if (!m) throw new Error("no " + selector + " block");
  const out: Record<string, string> = {};
  for (const d of m[1]!.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)) out[d[1]!] = d[2]!.trim();
  return out;
}

const light = block(":root");
const dark = { ...light, ...block(".dark") };

type Rgba = [number, number, number, number];

/** OKLCH (with an optional alpha) to sRGB components in 0..1. */
function oklch(value: string): Rgba {
  const m = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+)%)?\s*\)$/.exec(value);
  if (!m) throw new Error("not oklch: " + value);
  const [L, C, H] = [Number(m[1]), Number(m[2]), (Number(m[3]) * Math.PI) / 180];
  const a = C * Math.cos(H);
  const b = C * Math.sin(H);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s,
  ].map((x) => Math.min(Math.max(x, 0), 1));
  const enc = lin.map((x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
  return [enc[0]!, enc[1]!, enc[2]!, m[4] ? Number(m[4]) / 100 : 1];
}

function resolve(tokens: Record<string, string>, name: string): string {
  let v = tokens[name];
  for (let i = 0; v && v.startsWith("var(") && i < 5; i++) v = tokens[v.slice(4, -1)];
  if (!v) throw new Error("no token " + name);
  return v;
}

function over(fg: Rgba, bg: Rgba): Rgba {
  const a = fg[3];
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
}

function luminance([r, g, b]: Rgba): number {
  const f = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(tokens: Record<string, string>, fg: string, bg: string): number {
  const b = oklch(resolve(tokens, bg));
  const f = over(oklch(resolve(tokens, fg)), b);
  const [x, y] = [luminance(f), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

/** [foreground, background, minimum ratio] */
const PAIRS: [string, string, number][] = [
  ["--foreground", "--background", 4.5],
  ["--foreground", "--card", 4.5],
  ["--foreground", "--popover", 4.5],
  ["--foreground", "--muted", 4.5],
  ["--foreground", "--bs-surface-sunken", 4.5],
  ["--card-foreground", "--card", 4.5],
  ["--popover-foreground", "--popover", 4.5],
  ["--bs-foreground-subtle", "--background", 4.5],
  ["--muted-foreground", "--background", 4.5],
  ["--muted-foreground", "--card", 4.5],
  ["--muted-foreground", "--muted", 4.5],
  ["--primary", "--background", 4.5],
  ["--primary-foreground", "--primary", 4.5],
  ["--secondary-foreground", "--secondary", 4.5],
  ["--accent-foreground", "--accent", 4.5],
  ["--destructive", "--background", 4.5],
  ["--bs-destructive-foreground", "--destructive", 4.5],
  ["--bs-success-foreground", "--bs-success", 4.5],
  ["--bs-warning-foreground", "--bs-warning", 4.5],
  ["--bs-info-foreground", "--bs-info", 4.5],
  ["--bs-neutral-foreground", "--bs-neutral", 4.5],
  ["--bs-success", "--background", 3],
  ["--bs-warning", "--background", 1.5], // a yellow dot or icon next to its label; never text
  ["--bs-info", "--background", 3],
  ["--sidebar-foreground", "--sidebar", 4.5],
  ["--sidebar-accent-foreground", "--sidebar-accent", 4.5],
  ["--sidebar-primary-foreground", "--sidebar-primary", 4.5],
  ["--bs-border-strong", "--background", 1.5],
  // The focus ring is the only sign of focus on many elements: 3:1 like any other UI component (WCAG 1.4.11).
  ["--ring", "--background", 3],
  ["--ring", "--card", 3],
  ["--ring", "--sidebar", 3],
];

describe("token contrast", () => {
  for (const [mode, tokens] of [["light", light], ["dark", dark]] as const) {
    for (const [fg, bg, min] of PAIRS) {
      it(mode + ": " + fg + " on " + bg + " ≥ " + min, () => {
        expect(contrast(tokens, fg, bg)).toBeGreaterThanOrEqual(min);
      });
    }
  }

  it("brand colours keep their contrast at any hue", () => {
    for (let hue = 0; hue < 360; hue += 15) {
      for (const [mode, base] of [["light", light], ["dark", dark]] as const) {
        const t = { ...base, ...brandTokens({ chroma: 0.2, hue }, mode) };
        expect(contrast(t, "--primary-foreground", "--primary"), mode + " hue " + hue).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t, "--accent-foreground", "--accent"), mode + " hue " + hue).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t, "--primary", "--background"), mode + " hue " + hue).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t, "--ring", "--background"), mode + " hue " + hue).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
