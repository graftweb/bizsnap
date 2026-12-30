import { describe, expect, it, vi } from "vitest";
import { indexCatalog } from "../src/catalog";
import { navigateRequestHandler } from "../src/graft/contracts";
import { graftConfirm, graftPrompt, graftShortcut, graftToast } from "../src/graft/graft-ui";
import { catalog, pkg } from "./fixtures";

describe("graft.ui.* on the Shell's UI", () => {
  it("maps toasts", () => {
    expect(graftToast("Saved", { kind: "success", durationMs: 120_000 })).toEqual({ title: "Saved", level: "success", durationMs: 60_000 });
    expect(graftToast("Hi", { kind: "loud" })).toEqual({ title: "Hi" });
    expect(() => graftToast("", {})).toThrow(TypeError);
  });

  it("uses the message as the title, or as the description when there is a title", () => {
    expect(graftConfirm("Delete it?", { destructive: true, confirmLabel: "Delete" })).toEqual({ title: "Delete it?", destructive: true, confirmLabel: "Delete" });
    expect(graftConfirm("It cannot be undone.", { title: "Delete?" })).toEqual({ title: "Delete?", description: "It cannot be undone." });
    expect(graftPrompt("Name", { defaultValue: "x", placeholder: "A name" })).toEqual({ title: "Name", defaultValue: "x", placeholder: "A name" });
  });

  it("reads Graft's shortcut notation", () => {
    expect(graftShortcut("Mod+K")).toEqual({ key: "K", ctrlKey: true });
    expect(graftShortcut("Shift+Alt+Escape")).toEqual({ key: "Escape", shiftKey: true, altKey: true });
    expect(() => graftShortcut("Hyper+K")).toThrow(/modifier/);
    expect(() => graftShortcut("Mod+")).toThrow(TypeError);
  });
});

describe("app.navigateHost", () => {
  const index = indexCatalog(catalog(pkg("a.sales")));
  const app = { kind: "app", appId: "a.sales.web", instanceId: "i1" } as const;
  const setup = () => {
    const navigate = vi.fn();
    const openTab = vi.fn();
    return { navigate, openTab, handle: navigateRequestHandler({ index: () => index, navigate, openTab }) };
  };

  it("goes where bizsnap.nav would", () => {
    const s = setup();
    expect(s.handle({ to: { app: "a.sales.web", route: "/deals/1" }, hostUrl: null, newTab: false, replace: true }, app)).toBe(true);
    expect(s.navigate).toHaveBeenCalledWith("/sales/deals/1", { replace: true });
    expect(s.handle({ to: "/settings", hostUrl: "/settings", newTab: true, replace: false }, app)).toBe(true);
    expect(s.openTab).toHaveBeenCalledWith("/settings");
  });

  it("refuses what it cannot resolve", () => {
    const s = setup();
    expect(s.handle({ to: { app: "nope.web", route: "/" }, hostUrl: null, newTab: false, replace: false }, app)).toBe(false);
    expect(s.handle({ to: "//evil.example", hostUrl: null, newTab: false, replace: false }, app)).toBe(false);
    expect(s.navigate).not.toHaveBeenCalled();
  });
});
