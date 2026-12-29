import { all, json } from "./db.js";
import { allows, ADMIN_PERMISSION } from "./rbac.js";

/**
 * How many active administrators there would be: users with a role that allows the admin permission. `without`
 * leaves a user out (being disabled, deleted or given other roles); `roleChange` replaces one role's permissions
 * (null: the role is deleted).
 */
export async function countAdmins(db: D1Database, tenantId: string, o: { without?: string; roleChange?: { id: string; permissions: string[] | null } } = {}): Promise<number> {
  const roles = await all<{ id: string; permissions: string }>(db, "SELECT id, permissions FROM roles WHERE tenant_id = ?", tenantId);
  const adminRoles = roles
    .map((r) => ({ id: r.id, permissions: o.roleChange?.id === r.id ? o.roleChange.permissions : json<string[]>(r.permissions, []) }))
    .filter((r) => r.permissions !== null && allows(r.permissions, ADMIN_PERMISSION))
    .map((r) => r.id);
  if (adminRoles.length === 0) return 0;
  const rows = await all<{ user_id: string }>(
    db,
    `SELECT DISTINCT ur.user_id FROM user_roles ur JOIN users u ON u.tenant_id = ur.tenant_id AND u.id = ur.user_id WHERE ur.tenant_id = ? AND u.status = 'active' AND ur.role_id IN (${adminRoles.map(() => "?").join(",")})`,
    tenantId,
    ...adminRoles,
  );
  return rows.filter((r) => r.user_id !== o.without).length;
}
