import type { Localized } from "@bizsnap/manifest";
import type { BizSnapManifest } from "@bizsnap/manifest";
import { json, reads, stmt } from "./db.js";
import { allows, BASE_PERMISSIONS } from "./rbac.js";

/** Whether a user's roles let them use an app at all: any of its functions, or it has no backend to guard. */
export function usesApp(rbac: readonly string[], appId: string, hasBackEnd: boolean): boolean {
  if (!hasBackEnd) return true;
  return [...rbac, ...BASE_PERMISSIONS].some((g) => g === "*" || g.startsWith(`app:${appId}:`));
}

/**
 * The file name a front end is downloaded as: its version and content hash, so that a package uploaded again with the
 * same version and other contents is never served from a browser's cache (the downloads are immutable).
 */
export const graftFile = (version: string, contentHash: string) => `${version}-${contentHash.slice(0, 16)}.graft`;

const fileUrl = (id: string, version: string, path: string) => `/api/catalog/packages/${encodeURIComponent(id)}/${encodeURIComponent(version)}/files/${path.split("/").map(encodeURIComponent).join("/")}`;

/** GET /api/catalog for a user: what they can use of the installed packages. */
export async function catalogFor(db: D1Database, tenantId: string, rbac: string[]) {
  const [revision, installed, frontEnds, withBackEnd] = await reads(db, [
    stmt(db, "SELECT catalog_revision FROM tenants WHERE id = ?", tenantId),
    stmt(db, "SELECT i.package_id, i.version, v.manifest FROM installs i JOIN package_versions v ON v.tenant_id = i.tenant_id AND v.package_id = i.package_id AND v.version = i.version WHERE i.tenant_id = ? AND i.status IN ('installed', 'upgrading') ORDER BY i.package_id", tenantId),
    stmt(db, "SELECT app_id, version, content_hash FROM catalog_apps WHERE tenant_id = ?", tenantId),
    stmt(db, "SELECT app_id FROM apps WHERE tenant_id = ? AND has_back_end = 1", tenantId),
  ]);
  const t = revision![0] as { catalog_revision: number } | undefined;
  const rows = installed as { package_id: string; version: string; manifest: string }[];
  const catalog = frontEnds as { app_id: string; version: string; content_hash: string }[];
  const backEnds = new Set((withBackEnd as { app_id: string }[]).map((a) => a.app_id));
  const front = new Map(catalog.map((c) => [c.app_id, c]));
  const roles = [...rbac, ...BASE_PERMISSIONS];
  const packages = [];
  for (const row of rows) {
    const m = json<BizSnapManifest>(row.manifest, {} as BizSnapManifest);
    const visible = new Set(m.apps.filter((a) => usesApp(rbac, a.id, backEnds.has(a.id))).map((a) => a.id));
    if (visible.size === 0) continue;
    const may = (perms: string[] | undefined) => (perms ?? []).every((p) => allows(roles, p));
    const routes = (m.routes ?? []).filter((r) => visible.has(r.app));
    const underRoute = (path: string) => routes.some((r) => path === r.path || path.startsWith(r.path + "/") || path.startsWith(r.path + "?") || path.startsWith(r.path + "#"));
    packages.push({
      id: m.id,
      version: m.version,
      name: m.name as Localized,
      ...(m.description ? { description: m.description } : {}),
      ...(m.icon ? { iconUrl: fileUrl(m.id, m.version, m.icon) } : {}),
      ...(m.requires ? { requires: m.requires } : {}),
      apps: m.apps
        .filter((a) => visible.has(a.id) && front.has(a.id))
        .map((a) => {
          const c = front.get(a.id)!;
          return { appId: a.id, version: c.version, contentHash: c.content_hash, url: `/api/catalog/apps/${encodeURIComponent(a.id)}/${encodeURIComponent(graftFile(c.version, c.content_hash))}`, hasBackend: backEnds.has(a.id) };
        }),
      routes,
      widgets: (m.widgets ?? []).filter((w) => visible.has(w.app) && may(w.permissions)).map((w) => ({ ...w, ...(w.config ? { configSchemaUrl: fileUrl(m.id, m.version, w.config.schema) } : {}) })),
      shortcuts: (m.shortcuts ?? []).filter((s) => underRoute(s.path) && may(s.permissions)).map((s) => ({ ...s, ...(s.icon ? { iconUrl: fileUrl(m.id, m.version, s.icon) } : {}) })),
    });
  }
  return { revision: t?.catalog_revision ?? 0, packages };
}
