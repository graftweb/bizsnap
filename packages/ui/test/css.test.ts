import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync(new URL("../css/theme.css", import.meta.url), "utf8");

// A font size on html changes the rem, and with it every size of the Shell and the apps: only font-scale may.
it("sets no text size on html", () => {
  for (const m of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const selectors = m[1]!.split(",").map((s) => s.trim());
    if (!selectors.includes("html")) continue;
    expect(m[2]).not.toMatch(/@apply[^;]*\btext-(xs|sm|base|lg|dense|[2-9]?xl)\b/);
    expect(m[2]!.replace(/font-size:\s*calc\(100% \* var\(--bs-font-scale\)\)/, "")).not.toMatch(/font-size/);
  }
});
