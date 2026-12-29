import { describe, expect, it } from "vitest";
import { lightnessOf, shellTokens } from "../src/shell/brand";

describe("shellTokens", () => {
  it("takes the brand colour with readable text on it", () => {
    expect(shellTokens({ brandColor: "#1d4ed8" })).toEqual({ "--primary": "#1d4ed8", "--ring": "#1d4ed8", "--primary-foreground": "oklch(0.985 0 0)" });
    expect(shellTokens({ brandColor: "#facc15" })["--primary-foreground"]).toBe("oklch(0.205 0 0)");
    expect(shellTokens({ brandColor: "oklch(0.9 0.1 100)" })["--primary-foreground"]).toBe("oklch(0.205 0 0)");
  });

  it("drops what is not a colour, and adds density and text size", () => {
    expect(shellTokens({ brandColor: "red; background: url(x)" })).toEqual({});
    expect(shellTokens({ density: "compact", fontScale: 1.1 })).toEqual({ "--bs-density": "compact", "--bs-font-scale": "1.1" });
    expect(shellTokens({ fontScale: 1 })).toEqual({});
  });

  it("tells the lightness of hex, rgb and oklch colours", () => {
    expect(lightnessOf("#fff")).toBeCloseTo(1);
    expect(lightnessOf("#000000")).toBe(0);
    expect(lightnessOf("rgb(255 255 255)")).toBeCloseTo(1);
    expect(lightnessOf("oklch(55% 0.2 260)")).toBe(0.55);
    expect(lightnessOf("hsl(0 0% 50%)")).toBeUndefined();
  });
});
