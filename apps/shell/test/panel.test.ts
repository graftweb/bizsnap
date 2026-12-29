import { describe, expect, it } from "vitest";
import { panelOf, withoutPanel, withPanel } from "../src/layout/panel";

const loc = (href: string) => {
  const u = new URL(href, "https://shell.invalid");
  return { pathname: u.pathname, search: u.search, hash: u.hash };
};

describe("side panel URLs", () => {
  it("puts the panel's app and route in the search, replacing another panel", () => {
    const href = withPanel(loc("/crm/deals?tab=open#top"), "acme.crm.web", "/deals/7?x=1");
    expect(href).toBe("/crm/deals?tab=open&panel=acme.crm.web&panel.route=%2Fdeals%2F7%3Fx%3D1#top");
    expect(panelOf(loc(href).search)).toBe("acme.crm.web");
    expect(withPanel(loc(href), "b.web", "/")).toBe("/crm/deals?tab=open&panel=b.web#top");
    expect(withoutPanel(loc(href))).toBe("/crm/deals?tab=open#top");
  });

  it("ignores what is not an app id", () => {
    expect(panelOf("?panel=..%2Fx")).toBeUndefined();
    expect(panelOf("?tab=1")).toBeUndefined();
  });
});
