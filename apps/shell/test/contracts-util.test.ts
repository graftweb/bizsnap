import { describe, expect, it } from "vitest";
import { indexCatalog } from "../src/catalog";
import { checkAuditEntry } from "../src/graft/audit";
import { resolveNavTarget } from "../src/graft/nav";
import { RateLimiter } from "../src/graft/rate-limit";
import { catalog, pkg } from "./fixtures";

describe("resolveNavTarget", () => {
  const index = indexCatalog(catalog(pkg("a.sales")));

  it("accepts Shell paths and app routes", () => {
    expect(resolveNavTarget(index, { path: "/settings?tab=theme" })).toBe("/settings?tab=theme");
    expect(resolveNavTarget(index, { path: "/sales/../admin" })).toBe("/admin");
    expect(resolveNavTarget(index, { app: "a.sales.web", route: "/deals/1" })).toBe("/sales/deals/1");
  });

  it("never leads off the Shell", () => {
    for (const path of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "/a\nb"]) {
      expect(() => resolveNavTarget(index, { path })).toThrow(TypeError);
    }
    expect(() => resolveNavTarget(index, { app: "nope.web" })).toThrow(/no Shell route/);
  });
});

describe("checkAuditEntry", () => {
  it("keeps the known fields only", () => {
    expect(checkAuditEntry({ action: "deal.approve", target: { type: "deal", id: "7", label: "Big", x: 1 }, data: { amount: 3 }, extra: 1 })).toEqual({
      action: "deal.approve",
      target: { type: "deal", id: "7", label: "Big" },
      data: { amount: 3 },
    });
  });

  it("rejects malformed entries", () => {
    expect(() => checkAuditEntry({ action: "approve" })).toThrow(TypeError);
    expect(() => checkAuditEntry({ action: "deal.approve", target: { id: "7" } })).toThrow(TypeError);
    expect(() => checkAuditEntry({ action: "deal.approve", data: [1] })).toThrow(TypeError);
    expect(() => checkAuditEntry({ action: "deal.approve", data: { s: "x".repeat(9000) } })).toThrow(/8 KiB/);
  });
});

describe("RateLimiter", () => {
  it("allows a burst, then refills over time per key", () => {
    let now = 0;
    const rl = new RateLimiter(2, 1, () => now);
    expect([rl.take("a"), rl.take("a"), rl.take("a"), rl.take("b")]).toEqual([true, true, false, true]);
    now = 1000;
    expect(rl.take("a")).toBe(true);
    expect(rl.take("a")).toBe(false);
  });
});
