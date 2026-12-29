import type { Localized, RouteDecl, ShortcutDecl, WidgetDecl } from "@bizsnap/manifest";
import { localize } from "../lib/localize";
import type { Catalog, CatalogApp, CatalogPackage } from "../api/types";

/** Paths the Shell keeps for itself; no package may bind them or below them. */
export const RESERVED_PATHS = ["/apps", "/settings", "/admin", "/api", "/login", "/_"];

export interface IndexedRoute extends RouteDecl {
  package: string;
}
export interface IndexedShortcut extends ShortcutDecl {
  iconUrl?: string;
  package: string;
  /** "<package>/<id>", the key prefs use. */
  key: string;
}
export interface IndexedWidget extends WidgetDecl {
  configSchemaUrl?: string;
  package: string;
  key: string;
}

/** The catalog, indexed for lookups. */
export interface CatalogIndex {
  revision: number;
  packages: Map<string, CatalogPackage>;
  /** App id → its package. */
  appPackage: Map<string, CatalogPackage>;
  apps: Map<string, CatalogApp>;
  /** Longest path first. */
  routes: IndexedRoute[];
  shortcuts: IndexedShortcut[];
  widgets: IndexedWidget[];
}

export const EMPTY_INDEX: CatalogIndex = indexCatalog({ revision: 0, packages: [] });

export function indexCatalog(catalog: Catalog): CatalogIndex {
  const packages = new Map<string, CatalogPackage>();
  const appPackage = new Map<string, CatalogPackage>();
  const apps = new Map<string, CatalogApp>();
  const routes: IndexedRoute[] = [];
  const shortcuts: IndexedShortcut[] = [];
  const widgets: IndexedWidget[] = [];
  const claimed = new Set<string>();
  for (const pkg of catalog.packages) {
    packages.set(pkg.id, pkg);
    for (const a of pkg.apps) {
      appPackage.set(a.appId, pkg);
      apps.set(a.appId, a);
    }
    for (const r of pkg.routes) {
      const path = normalizePath(r.path);
      // The backend checks these at install; a catalog that breaks them anyway loses the route, not the Shell.
      if (!apps.has(r.app) || isReserved(path) || claimed.has(path)) continue;
      claimed.add(path);
      routes.push({ ...r, path, package: pkg.id });
    }
    for (const s of pkg.shortcuts) shortcuts.push({ ...s, package: pkg.id, key: pkg.id + "/" + s.id });
    for (const w of pkg.widgets) if (apps.has(w.app)) widgets.push({ ...w, package: pkg.id, key: pkg.id + "/" + w.id });
  }
  routes.sort((a, b) => b.path.length - a.path.length);
  return { revision: catalog.revision, packages, appPackage, apps, routes, shortcuts, widgets };
}

export function normalizePath(path: string): string {
  const p = "/" + path.split("/").filter(Boolean).join("/");
  return p.toLowerCase();
}

export function isReserved(path: string): boolean {
  return path === "/" || RESERVED_PATHS.some((r) => path === r || path.startsWith(r + "/"));
}

/** The route whose path is a prefix of pathname (segment-wise), if any. */
export function matchRoute(index: CatalogIndex, pathname: string): IndexedRoute | undefined {
  const p = pathname.toLowerCase();
  return index.routes.find((r) => p === r.path || p.startsWith(r.path + "/"));
}

/** The Shell path of an app's route: its route declaration's path plus the route within the bound scope. */
export function shellPathFor(index: CatalogIndex, appId: string, route = "/"): string | undefined {
  if (!route.startsWith("/") || route.startsWith("//")) return undefined;
  for (const r of index.routes) {
    if (r.app !== appId) continue;
    const scope = r.scope && r.scope !== "/" ? r.scope.replace(/\/+$/, "") : "";
    if (scope && route !== scope && !route.startsWith(scope + "/") && !route.startsWith(scope + "?") && !route.startsWith(scope + "#")) continue;
    const rest = route.slice(scope.length);
    if (rest === "" || rest === "/") return r.path;
    return rest.startsWith("/?") || rest.startsWith("/#") ? r.path + rest.slice(1) : r.path + rest;
  }
  return undefined;
}

/** The app and its route for a Shell path below a package route (what shellPathFor reverses). */
export function appRouteFor(index: CatalogIndex, path: string): { app: string; route: string } | undefined {
  const url = new URL(path, "https://shell.invalid");
  const r = matchRoute(index, url.pathname);
  if (!r) return undefined;
  const scope = r.scope && r.scope !== "/" ? r.scope.replace(/\/+$/, "") : "";
  const rest = url.pathname.slice(r.path.length);
  return { app: r.app, route: (rest ? scope + rest : scope || "/") + url.search + url.hash };
}

/** Whether a granted list of permissions (wildcards allowed) covers every wanted one. */
export function hasAll(granted: readonly string[], wanted: readonly string[] | undefined, covers: (g: string, w: string) => boolean): boolean {
  return (wanted ?? []).every((w) => granted.some((g) => covers(g, w)));
}

export function text(value: Localized | undefined, locale: string): string {
  return localize(value, locale);
}
