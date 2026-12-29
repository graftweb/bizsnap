import type { Localized } from "@bizsnap/manifest";
import type { UserInfo } from "@bizsnap/sdk";
import { all, first, json } from "./db.js";

export interface TenantSettings {
  defaultLocale: string;
  defaultTimeZone: string;
  /** Lifetime of Rootstock access tokens, 30–600 s. */
  tokenTtlSeconds: number;
}

export const DEFAULT_SETTINGS: TenantSettings = { defaultLocale: "zh-CN", defaultTimeZone: "Asia/Shanghai", tokenTtlSeconds: 120 };

export interface TenantRow {
  id: string;
  name: string;
  logo_url: string | null;
  brand_color: string | null;
  settings: string;
  signing_key: string;
  catalog_revision: number;
  created_at: number;
}

export interface UserRow {
  tenant_id: string;
  id: string;
  login: string;
  name: string;
  email: string | null;
  avatar_url: string | null;
  locale: string | null;
  time_zone: string | null;
  status: "active" | "disabled";
  must_change_password: number;
  password_hash: string;
  created_at: number;
  last_login_at: number | null;
  revision: number;
}

export interface RoleRow {
  tenant_id: string;
  id: string;
  name: string;
  description: string | null;
  permissions: string;
  builtin: number;
  source: string | null;
  revision: number;
}

export interface AppRow {
  tenant_id: string;
  app_id: string;
  package_id: string;
  name: string | null;
  scopes: string;
  delegate: string;
  reasons: string;
  offline: number;
  has_front_end: number;
  has_back_end: number;
}

export const tenantSettings = (t: TenantRow): TenantSettings => ({ ...DEFAULT_SETTINGS, ...json<Partial<TenantSettings>>(t.settings, {}) });

export const tenantInfo = (t: TenantRow) => ({
  id: t.id,
  name: t.name,
  ...(t.logo_url ? { logoUrl: t.logo_url } : {}),
  ...(t.brand_color ? { brandColor: t.brand_color } : {}),
});

export const iso = (ms: number) => new Date(ms).toISOString();

export async function userRoles(db: D1Database, tenantId: string, userId: string): Promise<string[]> {
  return (await all<{ role_id: string }>(db, "SELECT role_id FROM user_roles WHERE tenant_id = ? AND user_id = ? ORDER BY role_id", tenantId, userId)).map((r) => r.role_id);
}

/** A user's role ids and the union of their permissions, from rows of (role_id, permissions). */
export function rolesFrom(rows: { role_id: string; permissions: string | null }[]): { roles: string[]; permissions: string[] } {
  return { roles: rows.map((r) => r.role_id), permissions: [...new Set(rows.flatMap((r) => json<string[]>(r.permissions, [])))] };
}

export const ROLES_SQL = "SELECT ur.role_id, r.permissions FROM user_roles ur LEFT JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id WHERE ur.tenant_id = ? AND ur.user_id = ? ORDER BY ur.role_id";

export async function userRolesAndPermissions(db: D1Database, tenantId: string, userId: string): Promise<{ roles: string[]; permissions: string[] }> {
  return rolesFrom(await all<{ role_id: string; permissions: string | null }>(db, ROLES_SQL, tenantId, userId));
}

/** The union of the permissions of a user's roles. */
export async function userPermissions(db: D1Database, tenantId: string, userId: string): Promise<string[]> {
  const rows = await all<{ permissions: string }>(db, "SELECT r.permissions FROM user_roles ur JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id WHERE ur.tenant_id = ? AND ur.user_id = ?", tenantId, userId);
  return [...new Set(rows.flatMap((r) => json<string[]>(r.permissions, [])))];
}

export function userInfo(t: TenantRow, u: UserRow, roles: string[]): UserInfo {
  const s = tenantSettings(t);
  return {
    id: u.id,
    name: u.name,
    ...(u.email ? { email: u.email } : {}),
    ...(u.avatar_url ? { avatarUrl: u.avatar_url } : {}),
    locale: u.locale ?? s.defaultLocale,
    timeZone: u.time_zone ?? s.defaultTimeZone,
    roles,
    tenant: { id: t.id, name: t.name },
  };
}

export function roleOut(r: RoleRow) {
  return {
    id: r.id,
    name: json<Localized>(r.name, r.name),
    ...(r.description ? { description: json<Localized>(r.description, r.description) } : {}),
    permissions: json<string[]>(r.permissions, []),
    builtin: r.builtin === 1,
    ...(r.source ? { source: json<{ package: string; role: string }>(r.source, { package: "", role: "" }) } : {}),
    revision: r.revision,
  };
}

export const getUser = (db: D1Database, tenantId: string, userId: string) => first<UserRow>(db, "SELECT * FROM users WHERE tenant_id = ? AND id = ?", tenantId, userId);
export const getApp = (db: D1Database, tenantId: string, appId: string) => first<AppRow>(db, "SELECT * FROM apps WHERE tenant_id = ? AND app_id = ?", tenantId, appId);
export const getTenantRow = (db: D1Database, tenantId: string) => first<TenantRow>(db, "SELECT * FROM tenants WHERE id = ?", tenantId);

/** The other apps of an app's package. */
export const PACKAGE_APPS_SQL = "SELECT b.app_id FROM apps a JOIN apps b ON b.tenant_id = a.tenant_id AND b.package_id = a.package_id AND b.app_id != a.app_id WHERE a.tenant_id = ? AND a.app_id = ? ORDER BY b.app_id";

export async function packageApps(db: D1Database, tenantId: string, appId: string): Promise<string[]> {
  return (await all<{ app_id: string }>(db, PACKAGE_APPS_SQL, tenantId, appId)).map((r) => r.app_id);
}

export const ORG_UNITS_SQL = "SELECT unit_id FROM user_org_units WHERE tenant_id = ? AND user_id = ? ORDER BY unit_id";

export async function userOrgUnits(db: D1Database, tenantId: string, userId: string): Promise<string[]> {
  return (await all<{ unit_id: string }>(db, ORG_UNITS_SQL, tenantId, userId)).map((r) => r.unit_id);
}
