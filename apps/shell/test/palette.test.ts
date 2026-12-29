import { describe, expect, it } from "vitest";
import { indexCatalog } from "../src/catalog";
import { localize } from "../src/lib/localize";
import { paletteItems, searchPalette } from "../src/shell/palette";
import { catalog, pkg } from "./fixtures";

const index = indexCatalog(
  catalog(
    pkg("acme.crm", {
      name: { en: "CRM" },
      routes: [{ path: "/crm", app: "acme.crm.web" }],
      shortcuts: [
        { id: "deals", title: { en: "Deals" }, path: "/crm/deals" },
        { id: "new", title: { en: "New deal" }, path: "/crm/deals/new", group: { en: "Quick actions" } },
      ],
    }),
  ),
);
const items = paletteItems(index, (v) => localize(v, "en"), [{ label: "Dashboard", path: "/" }, { label: "Settings", path: "/settings" }]);

describe("command palette", () => {
  it("offers the Shell's pages, the apps and the shortcuts", () => {
    expect(items.map((i) => [i.kind, i.label, i.path])).toEqual([
      ["page", "Dashboard", "/"],
      ["page", "Settings", "/settings"],
      ["app", "CRM", "/crm"],
      ["shortcut", "Deals", "/crm/deals"],
      ["shortcut", "New deal", "/crm/deals/new"],
    ]);
    expect(items.find((i) => i.label === "New deal")!.detail).toBe("CRM · Quick actions");
  });

  it("finds by every word, best matches first", () => {
    expect(searchPalette(items, "deal").map((i) => i.label)).toEqual(["Deals", "New deal"]);
    expect(searchPalette(items, "crm new").map((i) => i.label)).toEqual(["New deal"]);
    expect(searchPalette(items, "quick").map((i) => i.label)).toEqual(["New deal"]);
    expect(searchPalette(items, "zzz")).toEqual([]);
    expect(searchPalette(items, " ")).toHaveLength(5);
  });
});
