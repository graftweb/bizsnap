import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync(new URL("../css/theme.css", import.meta.url), "utf8");

// Mixing in oklch interpolates the hue: with an achromatic background (hue 0) a green turns pink. oklab does not.
it("mixes the subtle colours in oklab", () => {
  expect(css).not.toMatch(/color-mix\(in oklch/);
});

// A font size on html changes the rem, and with it every size of the Shell and the apps: only font-scale may.
it("sets no text size on html", () => {
  for (const m of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const selectors = m[1]!.split(",").map((s) => s.trim());
    if (!selectors.includes("html")) continue;
    expect(m[2]).not.toMatch(/@apply[^;]*\btext-(xs|sm|base|lg|dense|[2-9]?xl)\b/);
    expect(m[2]!.replace(/font-size:\s*calc\(100% \* var\(--bs-font-scale\)\)/, "")).not.toMatch(/font-size/);
  }
});

// Before an app connects, only the runtime origin's data-graft-theme says the host is dark.
it("applies the dark values to data-graft-theme=dark", () => {
  expect(css).toMatch(/^:root\[data-graft-theme="dark"\],\n\.dark \{\n {2}--background:/m);
  expect(css).toMatch(/@custom-variant dark \(&:where\([^)]*\[data-graft-theme="dark"\] \*\)\)/);
});
