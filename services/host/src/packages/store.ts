/*
 * Package rows and files: uploading a .bizsnap (checked, stored in R2 with its front ends and static files taken
 * out), and reading back a version with its check result.
 */
import { checkPackage as checkGraft } from "@graftweb/pack";
import { checkPackage, sha256Digest, unpack, UnpackError, UNPACK_LIMITS, type BizSnapManifest, type CheckedApp, type CheckResult, type PackageFiles } from "@bizsnap/manifest";
import type { Env } from "../env.js";
import { all, first, json, run, stmt } from "../db.js";
import { conflict, HttpError, notFound } from "../errors.js";
import type { InstalledPackage } from "./plan.js";
import { fileKey, graftKey, isPublicFile, packageKey, readBytes } from "./files.js";

export const MAX_PACKAGE_BYTES = 50 * 1024 * 1024;

export interface VersionRow {
  tenant_id: string;
  package_id: string;
  version: string;
  manifest: string;
  digest: string;
  size: number;
  issues: string;
  apps: string;
  uploaded_at: number;
  uploaded_by: string | null;
}

export interface InstallRow {
  tenant_id: string;
  package_id: string;
  version: string;
  status: "installing" | "installed" | "upgrading" | "failed" | "uninstalling";
  installed_at: number;
  updated_at: number;
}

/** Per app of a version: its front end as clients get it, and its backend package. */
export interface VersionApps {
  [appId: string]: { graft?: { version: string; contentHash: string; key: string }; rootstock?: { version: string } };
}

export interface Loaded {
  row: VersionRow;
  manifest: BizSnapManifest;
  files: PackageFiles;
  check: Extract<CheckResult, { ok: true }>;
}

/** Checks and stores an uploaded package. A version that exists with other contents is a conflict. */
export async function storePackage(env: Env, tenantId: string, zip: Uint8Array, uploadedBy: string): Promise<{ row: VersionRow; check: CheckResult }> {
  let files: PackageFiles;
  try {
    files = unpack(zip);
  } catch (e) {
    if (e instanceof UnpackError) throw new HttpError(422, "E_PACKAGE_INVALID", "the package cannot be unpacked: " + e.message, { issues: [] });
    throw new HttpError(422, "E_PACKAGE_INVALID", "the body is not a .bizsnap (ZIP) file", { issues: [] });
  }
  const check = await checkPackage(files);
  if (!check.ok) throw new HttpError(422, "E_PACKAGE_INVALID", "the package is not valid", { issues: check.issues });
  const m = check.manifest;
  const digest = await sha256Digest(zip);
  const existing = await first<VersionRow>(env.DB, "SELECT * FROM package_versions WHERE tenant_id = ? AND package_id = ? AND version = ?", tenantId, m.id, m.version);
  if (existing) {
    if (existing.digest !== digest) throw conflict(`${m.id} ${m.version} was uploaded with other contents; raise the version`, { digest: existing.digest });
    return { row: existing, check };
  }

  const apps: VersionApps = {};
  for (const a of check.apps) {
    const decl = m.apps.find((x) => x.id === a.id)!;
    const entry: VersionApps[string] = {};
    if (decl.graft) {
      // A front end may not unpack to more than the whole package may.
      const g = await checkGraft(files.get(decl.graft)!, { limits: { maxFiles: UNPACK_LIMITS.maxEntries, maxTotalSize: UNPACK_LIMITS.maxBytes, maxFileSize: UNPACK_LIMITS.maxBytes } });
      if (!g.ok) throw new HttpError(422, "E_PACKAGE_INVALID", `${decl.graft} is not a valid Graft package`, { issues: g.issues.map((i) => ({ ...i, path: `${decl.graft}:${i.path}` })) });
      const key = graftKey(tenantId, a.id, g.index.version, g.index.contentHash);
      await env.PACKAGES.put(key, files.get(decl.graft)!, { httpMetadata: { contentType: "application/vnd.graft.package+zip" } });
      entry.graft = { version: g.index.version, contentHash: g.index.contentHash, key };
    }
    if (a.rootstock) entry.rootstock = { version: String(a.rootstock.manifest.version ?? "") };
    apps[a.id] = entry;
  }
  const schemas = (m.widgets ?? []).flatMap((w) => (w.config ? [w.config.schema] : []));
  const icons = new Set([m.icon, ...(m.shortcuts ?? []).map((s) => s.icon)].filter((x): x is string => typeof x === "string"));
  for (const [path, data] of files) if (isPublicFile(path, schemas) || icons.has(path)) await env.PACKAGES.put(fileKey(tenantId, m.id, m.version, path), data);
  await env.PACKAGES.put(packageKey(tenantId, m.id, m.version), zip, { httpMetadata: { contentType: "application/vnd.bizsnap.package+zip" } });

  const now = Date.now();
  await env.DB.batch([
    stmt(env.DB, "INSERT INTO packages (tenant_id, id, name, icon, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (tenant_id, id) DO UPDATE SET name = excluded.name, icon = excluded.icon", tenantId, m.id, JSON.stringify(m.name), m.icon ?? null, now),
    stmt(env.DB, "INSERT INTO package_versions (tenant_id, package_id, version, manifest, digest, size, issues, apps, uploaded_at, uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", tenantId, m.id, m.version, JSON.stringify(m), digest, zip.byteLength, JSON.stringify(check.issues), JSON.stringify(apps), now, uploadedBy),
  ]);
  return { row: (await first<VersionRow>(env.DB, "SELECT * FROM package_versions WHERE tenant_id = ? AND package_id = ? AND version = ?", tenantId, m.id, m.version))!, check };
}

export async function getVersion(env: Env, tenantId: string, id: string, version: string): Promise<VersionRow> {
  const row = await first<VersionRow>(env.DB, "SELECT * FROM package_versions WHERE tenant_id = ? AND package_id = ? AND version = ?", tenantId, id, version);
  if (!row) throw notFound(`${id} ${version} was not uploaded`);
  return row;
}

/** A version with its files and check result, read back from R2. */
export async function loadVersion(env: Env, tenantId: string, id: string, version: string): Promise<Loaded> {
  const row = await getVersion(env, tenantId, id, version);
  const zip = await readBytes(env.PACKAGES, packageKey(tenantId, id, version));
  if (!zip) throw new HttpError(500, "E_INTERNAL", `the file of ${id} ${version} is missing`);
  const files = unpack(zip);
  const check = await checkPackage(files);
  if (!check.ok) throw new HttpError(500, "E_INTERNAL", `${id} ${version} no longer passes its checks`, { issues: check.issues });
  return { row, manifest: check.manifest, files, check };
}

export async function getInstall(db: D1Database, tenantId: string, id: string): Promise<InstallRow | undefined> {
  return first<InstallRow>(db, "SELECT * FROM installs WHERE tenant_id = ? AND package_id = ?", tenantId, id);
}

/** Every installed package at its installed version. */
export async function installedPackages(db: D1Database, tenantId: string): Promise<InstalledPackage[]> {
  const rows = await all<{ package_id: string; version: string; manifest: string }>(db, "SELECT i.package_id, i.version, v.manifest FROM installs i JOIN package_versions v ON v.tenant_id = i.tenant_id AND v.package_id = i.package_id AND v.version = i.version WHERE i.tenant_id = ? AND i.status != 'uninstalling'", tenantId);
  return rows.map((r) => ({ id: r.package_id, version: r.version, manifest: json<BizSnapManifest>(r.manifest, {} as BizSnapManifest) }));
}

/** The checked apps of a stored version (for comparing with a new one). */
export async function versionApps(env: Env, tenantId: string, id: string, version: string): Promise<CheckedApp[]> {
  return (await loadVersion(env, tenantId, id, version)).check.apps;
}

export async function setInstall(db: D1Database, tenantId: string, id: string, version: string, status: InstallRow["status"]): Promise<void> {
  const now = Date.now();
  await run(db, "INSERT INTO installs (tenant_id, package_id, version, status, installed_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (tenant_id, package_id) DO UPDATE SET version = excluded.version, status = excluded.status, updated_at = excluded.updated_at", tenantId, id, version, status, now, now);
}
