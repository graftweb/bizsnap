import { describe, expect, it } from "vitest";
import { applyTheme, brandTokens, resolveMode, sanitizeTokens, syncTheme, type Theme, type ThemeRoot } from "@bizsnap/ui";

function fakeRoot() {
  const classes = new Set<string>();
  const style = new Map<string, string>();
  const attrs = new Map<string, string>();
  const root: ThemeRoot = {
    classList: { toggle: (t, force) => (force ? classes.add(t) : classes.delete(t)) },
    style: { setProperty: (k, v) => void style.set(k, v), removeProperty: (k) => style.delete(k) },
    setAttribute: (k, v) => void attrs.set(k, v),
    removeAttribute: (k) => void attrs.delete(k),
  };
  return { root, classes, style, attrs };
}

describe("sanitizeTokens", () => {
  it("keeps only overridable tokens with valid values", () => {
    expect(
      sanitizeTokens({
        "--primary": "oklch(0.5 0.2 30)",
        "--ring": "oklch(0.5 0.2 30 / 50%)",
        "--accent": "#ff00aa",
        "--radius": "0.375rem",
        "--bs-density": "compact",
        "--bs-font-scale": "1.1",
        "--background": "oklch(0 0 0)",
        "--foreground": "red",
      }),
    ).toEqual({
      "--primary": "oklch(0.5 0.2 30)",
      "--ring": "oklch(0.5 0.2 30 / 50%)",
      "--accent": "#ff00aa",
      "--radius": "0.375rem",
      "--bs-density": "compact",
      "--bs-font-scale": "1.1",
    });
  });

  it("refuses values that could escape the property", () => {
    expect(
      sanitizeTokens({
        "--primary": "red; background: url(https://evil.example)",
        "--accent": "oklch(0.5 0.2 30)}body{",
        "--radius": "calc(1px + 1px)",
        "--bs-density": "tiny",
        "--bs-font-scale": "3",
        "--primary-foreground": "x".repeat(100),
      }),
    ).toEqual({});
    expect(sanitizeTokens(null)).toEqual({});
    expect(sanitizeTokens({ "--primary": 42 })).toEqual({});
  });
});

describe("applyTheme", () => {
  it("sets the dark class, color-scheme, density and tokens", () => {
    const f = fakeRoot();
    expect(applyTheme({ mode: "dark", tokens: { "--primary": "oklch(0.6 0.1 200)", "--bs-density": "compact", "--background": "#000" } }, f.root)).toBe("dark");
    expect(f.classes.has("dark")).toBe(true);
    expect(f.style.get("color-scheme")).toBe("dark");
    expect(f.style.get("--primary")).toBe("oklch(0.6 0.1 200)");
    expect(f.style.has("--background")).toBe(false);
    expect(f.attrs.get("data-density")).toBe("compact");
  });

  it("removes what a later theme no longer sets", () => {
    const f = fakeRoot();
    applyTheme({ mode: "dark", tokens: { "--primary": "oklch(0.6 0.1 200)", "--bs-density": "compact" } }, f.root);
    applyTheme({ mode: "light" }, f.root);
    expect(f.classes.has("dark")).toBe(false);
    expect(f.style.get("color-scheme")).toBe("light");
    expect(f.style.has("--primary")).toBe(false);
    expect(f.attrs.has("data-density")).toBe(false);
  });

  it("falls back to the system preference without a theme", () => {
    const f = fakeRoot();
    expect(applyTheme(undefined, f.root)).toBe("light"); // no matchMedia in the test environment
    expect(applyTheme({ mode: "sepia" } as unknown as Theme, f.root)).toBe("light");
  });
});

describe("syncTheme", () => {
  it("applies the context's theme now and on every change", () => {
    const f = fakeRoot();
    let listener: ((c: { theme?: Theme }) => void) | undefined;
    const off = syncTheme({ context: { theme: { mode: "dark" } }, onContext: (fn) => ((listener = fn), () => (listener = undefined)) }, f.root);
    expect(f.classes.has("dark")).toBe(true);
    listener!({ theme: { mode: "light" } });
    expect(f.classes.has("dark")).toBe(false);
    off();
    expect(listener).toBeUndefined();
  });
});

describe("resolveMode", () => {
  it("resolves system to the system's mode", () => {
    expect(resolveMode("system", true)).toBe("dark");
    expect(resolveMode("system", false)).toBe("light");
    expect(resolveMode("dark", false)).toBe("dark");
  });
});

describe("brandTokens", () => {
  it("derives valid overridable tokens for both modes", () => {
    for (const mode of ["light", "dark"] as const) {
      const t = brandTokens({ chroma: 0.3, hue: -30 }, mode);
      expect(sanitizeTokens(t)).toEqual(t);
      expect(t["--primary"]).toMatch(/ 330\)$/);
    }
    expect(brandTokens({ chroma: 0.3, hue: 150 }, "light")["--primary"]).toBe("oklch(0.5 0.2 150)");
  });
});
