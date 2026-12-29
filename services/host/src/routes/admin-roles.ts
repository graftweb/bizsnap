import { Hono } from "hono";
import { audit } from "../audit.js";
import { countAdmins } from "../admins.js";
import type { AppEnv, Ctx } from "../context.js";
import { all, first, json, run } from "../db.js";
import { appsAllowed, revokeLostApps, syncUserOfflineConsents } from "../delegation.js";
import { publish } from "../hub/publish.js";
import { conflict, invalid, notFound } from "../errors.js";
import { admin, authed, jsonBody } from "../middleware.js";
import { roleOut, type RoleRow } from "../model.js";
import { allows, ADMIN_PERMISSION, isPermissionName } from "../rbac.js";
import { int, localized, object, ROLE_ID, str, strList } from "../validate.js";

function permissionsOf(b: Record<string, unknown>, optional: boolean): string[] | undefined {
  const list = strList(b, "permissions", { optional, max: 500 });
  if (list === undefined) return undefined;
  const bad = list.filter((p) => !isPermissionName(p));
  if (bad.length) throw invalid("not permission names: " + bad.join(", "), bad.map((p) => ({ path: "permissions", message: p })));
  return [...new Set(list)];
}

async function mustExist(c: Ctx, id: string): Promise<RoleRow> {
  const r = await first<RoleRow>(c.env.DB, "SELECT * FROM roles WHERE tenant_id = ? AND id = ?", c.get("tenant").id, id);
  if (!r) throw notFound("no such role");
  return r;
}

/** The members of a role after its permissions changed: apps they lost, and offline consents that follow their roles. */
async function resyncMembers(c: Ctx, roleId: string, before: string[], after: string[]): Promise<void> {
  const t = c.get("tenant");
  const users = await all<{ user_id: string }>(c.env.DB, "SELECT user_id FROM user_roles WHERE tenant_id = ? AND role_id = ?", t.id, roleId);
  const kept = new Set(await appsAllowed(c.env.DB, t.id, after));
  const dropped = (await appsAllowed(c.env.DB, t.id, before)).filter((id) => !kept.has(id));
  for (const u of users) {
    await revokeLostApps(c.env, t, u.user_id, dropped);
    await syncUserOfflineConsents(c.env, t, u.user_id);
  }
  if (users.length) await publish(c.env, t.id, { to: { users: users.map((u) => u.user_id) }, event: "permissions.changed", data: { app: "*", granted: [], revoked: [] } });
}

export const adminRoleRoutes = new Hono<AppEnv>()
  .use("*", authed, admin)
  .get("/", async (c) => {
    const rows = await all<RoleRow>(c.env.DB, "SELECT * FROM roles WHERE tenant_id = ? ORDER BY builtin DESC, id", c.get("tenant").id);
    return c.json({ items: rows.map(roleOut) });
  })
  .post("/", async (c) => {
    const b = object(await jsonBody(c));
    const t = c.get("tenant");
    const id = str(b, "id", { min: 1, max: 64, pattern: ROLE_ID });
    const name = localized(b, "name")!;
    const description = localized(b, "description", true);
    const permissions = permissionsOf(b, false)!;
    if (await first(c.env.DB, "SELECT 1 FROM roles WHERE tenant_id = ? AND id = ?", t.id, id)) throw conflict("a role with this id exists");
    await run(c.env.DB, "INSERT INTO roles (tenant_id, id, name, description, permissions) VALUES (?, ?, ?, ?, ?)", t.id, id, JSON.stringify(name), description === undefined ? null : JSON.stringify(description), JSON.stringify(permissions));
    await audit(c, t.id, { action: "role.create", target: { type: "role", id }, data: { permissions } });
    return c.json(roleOut(await mustExist(c, id)), 201);
  })
  .patch("/:id", async (c) => {
    const b = object(await jsonBody(c));
    const t = c.get("tenant");
    const r = await mustExist(c, c.req.param("id"));
    const revision = int(b, "revision", { min: 1 })!;
    if (revision !== r.revision) throw conflict("the role changed; reload it", { revision: r.revision });
    const name = localized(b, "name", true);
    const description = localized(b, "description", true);
    const permissions = permissionsOf(b, true);
    if (permissions && r.builtin === 1 && r.id === "admin") throw conflict("the permissions of the built-in admin role cannot change");
    if (permissions && allows(json<string[]>(r.permissions, []), ADMIN_PERMISSION) && !allows(permissions, ADMIN_PERMISSION)) {
      if ((await countAdmins(c.env.DB, t.id, { roleChange: { id: r.id, permissions } })) === 0) throw conflict("the tenant needs at least one active administrator");
    }
    await run(
      c.env.DB,
      "UPDATE roles SET name = coalesce(?, name), description = coalesce(?, description), permissions = coalesce(?, permissions), revision = revision + 1 WHERE tenant_id = ? AND id = ? AND revision = ?",
      name === undefined ? null : JSON.stringify(name),
      description === undefined ? null : JSON.stringify(description),
      permissions === undefined ? null : JSON.stringify(permissions),
      t.id,
      r.id,
      revision,
    );
    if (permissions) await resyncMembers(c, r.id, json<string[]>(r.permissions, []), permissions);
    await audit(c, t.id, { action: "role.update", target: { type: "role", id: r.id }, ...(permissions ? { data: { permissions, before: json<string[]>(r.permissions, []) } } : {}) });
    return c.json(roleOut(await mustExist(c, r.id)));
  })
  .delete("/:id", async (c) => {
    const t = c.get("tenant");
    const r = await mustExist(c, c.req.param("id"));
    if (r.builtin === 1) throw conflict("built-in roles cannot be deleted");
    const users = (await first<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM user_roles WHERE tenant_id = ? AND role_id = ?", t.id, r.id))?.n ?? 0;
    if (users > 0) throw conflict("the role is in use", { users });
    await run(c.env.DB, "DELETE FROM roles WHERE tenant_id = ? AND id = ?", t.id, r.id);
    await audit(c, t.id, { action: "role.delete", target: { type: "role", id: r.id } });
    return c.body(null, 204);
  });
