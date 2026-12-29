import { describe, expect, it } from "vitest";
import { appRouteFor, indexCatalog, isReserved, matchRoute, shellPathFor } from "../src/catalog";
import { catalog, pkg } from "./fixtures";

describe("indexCatalog", () => {
  it("drops routes on reserved paths, unknown apps and paths already claimed", () => {
    const index = indexCatalog(
      catalog(
        pkg("acme.crm", {
          routes: [
            { path: "/CRM/", app: "acme.crm.web" },
            { path: "/settings/crm", app: "acme.crm.web" },
            { path: "/ghost", app: "acme.ghost.web" },
          ],
        }),
        pkg("other.crm", { routes: [{ path: "/crm", app: "other.crm.web" }] }),
      ),
    );
    expect(index.routes.map((r) => [r.path, r.package])).toEqual([["/crm", "acme.crm"]]);
  });

  it("keys shortcuts and widgets by package", () => {
    const index = indexCatalog(
      catalog(
        pkg("acme.crm", {
          shortcuts: [{ id: "new", title: { en: "New" }, route: "/crm/new" }],
          widgets: [
            { id: "pipeline", app: "acme.crm.web", route: "/widgets/pipeline", title: { en: "Pipeline" } },
            { id: "orphan", app: "acme.none.web", route: "/w", title: { en: "Orphan" } },
          ],
        } as never),
      ),
    );
    expect(index.shortcuts.map((s) => s.key)).toEqual(["acme.crm/new"]);
    expect(index.widgets.map((w) => w.key)).toEqual(["acme.crm/pipeline"]);
  });
});

describe("matchRoute", () => {
  const index = indexCatalog(
    catalog(pkg("a.sales", { routes: [{ path: "/sales", app: "a.sales.web" }, { path: "/sales/reports", app: "a.sales.web" }] })),
  );

  it("prefers the longest path and matches whole segments only", () => {
    expect(matchRoute(index, "/sales/reports/q1")?.path).toBe("/sales/reports");
    expect(matchRoute(index, "/Sales/deals/7")?.path).toBe("/sales");
    expect(matchRoute(index, "/salesforce")).toBeUndefined();
  });
});

describe("shellPathFor", () => {
  const index = indexCatalog(
    catalog(
      pkg("a.sales", {
        routes: [
          { path: "/sales", app: "a.sales.web" },
          { path: "/reports", app: "a.sales.web", scope: "/reports" },
        ],
      }),
    ),
  );

  it("maps an app route into the Shell path of its binding", () => {
    expect(shellPathFor(index, "a.sales.web", "/")).toBe("/sales");
    expect(shellPathFor(index, "a.sales.web", "/deals/7?tab=log")).toBe("/sales/deals/7?tab=log");
    expect(shellPathFor(index, "a.sales.web", "/reports/q1")).toBe("/reports/q1");
    expect(shellPathFor(index, "a.sales.web", "/reports")).toBe("/reports");
  });

  it("maps a Shell path back to the app route", () => {
    for (const route of ["/", "/deals/7?tab=log", "/reports/q1", "/reports"]) {
      expect(appRouteFor(index, shellPathFor(index, "a.sales.web", route)!)).toEqual({ app: "a.sales.web", route });
    }
    expect(appRouteFor(index, "/elsewhere")).toBeUndefined();
  });

  it("refuses what is not an app route", () => {
    expect(shellPathFor(index, "a.sales.web", "//evil.example")).toBeUndefined();
    expect(shellPathFor(index, "a.sales.web", "deals")).toBeUndefined();
    expect(shellPathFor(index, "b.other.web", "/")).toBeUndefined();
  });
});

describe("isReserved", () => {
  it("covers the Shell's own paths and below", () => {
    expect(isReserved("/")).toBe(true);
    expect(isReserved("/admin/users")).toBe(true);
    expect(isReserved("/administration")).toBe(false);
  });
});
