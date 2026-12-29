import type { Catalog, CatalogPackage } from "../src/api/types";

export function pkg(id: string, over: Partial<CatalogPackage> = {}): CatalogPackage {
  const appId = id + ".web";
  return {
    id,
    version: "1.0.0",
    name: { en: id },
    apps: [{ appId, version: "1.0.0", contentHash: "h-" + appId, url: "/p/" + appId + ".graft", hasBackend: false }],
    routes: [{ path: "/" + id.split(".").pop(), app: appId }],
    widgets: [],
    shortcuts: [],
    ...over,
  };
}

export function catalog(...packages: CatalogPackage[]): Catalog {
  return { revision: 1, packages };
}
