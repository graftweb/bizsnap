import { Hono } from "hono";
import { audit } from "../audit.js";
import { countAdmins } from "../admins.js";
import type { AppEnv, Ctx } from "../context.js";
import { hashPassword, newId } from "../crypto.js";
import { all, first, run, stmt } from "../db.js";
import { appsAllowed, revokeLostApps, syncUserOfflineConsents } from "../delegation.js";
import { conflict, invalid, notFound } from "../errors.js";
import { admin, authed, jsonBody } from "../middleware.js";
import { getUser, iso, userOrgUnits, userPermissions, userRoles, type UserRow } from "../model.js";
import { allows, ADMIN_PERMISSION } from "../rbac.js";
import { adminClient } from "../rootstock.js";
import { endUserSessions } from "../session.js";
import { endLive, publish } from "../hub/publish.js";
import { int, LOGIN, MIN_PASSWORD, object, optStr, str, strList } from "../validate.js";

async function adminUser(db: D1Database, u: UserRow) {
  return {
    id: u.id,
    login: u.login,
    name: u.name,
    ...(u.email ? { email: u.email } : {}),
    roles: await userRoles(db, u.tenant_id, u.id),
    orgUnits: await userOrgUnits(db, u.tenant_id, u.id),
    status: u.status,
    mustChangePassword: u.must_change_password === 1,
    createdAt: iso(u.created_at),
    ...(u.last_login_at ? { lastLoginAt: iso(u.last_login_at) } : {}),
    revision: u.revision,
  };
}

async function checkUnits(db: D1Database, tenantId: string, units: string[]): Promise<void> {
  const known = new Set((await all<{ id: string }>(db, "SELECT id FROM org_units WHERE tenant_id = ?", tenantId)).map((r) => r.id));
  const unknown = units.filter((u) => !known.has(u));
  if (unknown.length) throw invalid("unknown org units: " + unknown.join(", "), unknown.map((u) => ({ path: "orgUnits", message: "unknown unit " + u })));
}

async function checkRoles(db: D1Database, tenantId: string, roles: string[]): Promise<void> {
  const known = new Set((await all<{ id: string }>(db, "SELECT id FROM roles WHERE tenant_id = ?", tenantId)).map((r) => r.id));
  const unknown = roles.filter((r) => !known.has(r));
  if (unknown.length) throw invalid("unknown roles: " + unknown.join(", "), unknown.map((r) => ({ path: "roles", message: "unknown role " + r })));
}

const EMAIL = /^[^\s@]+@[^\s@]+$/;

async function mustExist(c: Ctx, id: string): Promise<UserRow> {
  const u = await getUser(c.env.DB, c.get("tenant").id, id);
  if (!u) throw notFound("no such user");
  return u;
}

/** Ends what a user can still do with Rootstock: tokens issued so far and offline consents. */
async function revokeRootstock(c: Ctx, userId: string): Promise<void> {
  const a = await adminClient(c.env, c.get("tenant"));
  await a.revokeUser(userId).catch((e) => console.error("rootstock revokeUser failed", userId, e));
}

export const adminUserRoutes = new Hono<AppEnv>()
  .use("*", authed, admin)
  .get("/", async (c) => {
    const t = c.get("tenant");
    const q = c.req.query("q")?.trim().toLowerCase();
    const role = c.req.query("role");
    const status = c.req.query("status");
    const limit = Math.min(200, Math.max(1, Number(c.req.query("limit")) || 50));
    const cursor = c.req.query("cursor");
    const where = ["u.tenant_id = ?"];
    const args: (string | number)[] = [t.id];
    if (q) {
      where.push("(u.login LIKE ? OR lower(u.name) LIKE ? OR lower(coalesce(u.email, '')) LIKE ?)");
      const like = "%" + q.replace(/[%_]/g, "") + "%";
      args.push(like, like, like);
    }
    if (status === "active" || status === "disabled") (where.push("u.status = ?"), args.push(status));
    if (role) (where.push("EXISTS (SELECT 1 FROM user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id AND ur.role_id = ?)"), args.push(role));
    if (cursor) (where.push("u.login > ?"), args.push(cursor));
    const rows = await all<UserRow>(c.env.DB, `SELECT * FROM users u WHERE ${where.join(" AND ")} ORDER BY u.login LIMIT ?`, ...args, limit + 1);
    const page = rows.slice(0, limit);
    const items = [];
    for (const u of page) items.push(await adminUser(c.env.DB, u));
    return c.json({ items, ...(rows.length > limit ? { cursor: page[page.length - 1]!.login } : {}) });
  })
  .post("/", async (c) => {
    const b = object(await jsonBody(c));
    const t = c.get("tenant");
    const login = str(b, "login", { min: 1, max: 128 }).trim().toLowerCase();
    if (!LOGIN.test(login)) throw invalid("login may contain letters, digits and . _ @ + -", [{ path: "login", message: "invalid" }]);
    const name = str(b, "name", { min: 1, max: 100 });
    const email = optStr(b, "email", { max: 254, pattern: EMAIL });
    const password = str(b, "password", { min: MIN_PASSWORD, max: 1024 });
    const roles = strList(b, "roles", { optional: true, max: 50 }) ?? ["member"];
    await checkRoles(c.env.DB, t.id, roles);
    const units = strList(b, "orgUnits", { optional: true, max: 50 }) ?? [];
    await checkUnits(c.env.DB, t.id, units);
    if (await nameTaken(c.env.DB, t.id, [login, ...(email ? [email] : [])])) throw conflict("a user signs in with this login or email already");
    const id = newId();
    await c.env.DB.batch([
      stmt(c.env.DB, "INSERT INTO users (tenant_id, id, login, name, email, must_change_password, password_hash, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)", t.id, id, login, name, email ?? null, await hashPassword(password), Date.now()),
      ...roles.map((r) => stmt(c.env.DB, "INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES (?, ?, ?)", t.id, id, r)),
      ...units.map((o) => stmt(c.env.DB, "INSERT INTO user_org_units (tenant_id, user_id, unit_id) VALUES (?, ?, ?)", t.id, id, o)),
    ]);
    await audit(c, t.id, { action: "user.create", target: { type: "user", id, label: name }, data: { login, roles } });
    return c.json(await adminUser(c.env.DB, (await getUser(c.env.DB, t.id, id))!), 201);
  })
  .get("/:id", async (c) => c.json(await adminUser(c.env.DB, await mustExist(c, c.req.param("id")))))
  .patch("/:id", async (c) => {
    const b = object(await jsonBody(c));
    const t = c.get("tenant");
    const u = await mustExist(c, c.req.param("id"));
    const revision = int(b, "revision", { min: 1 })!;
    if (revision !== u.revision) throw conflict("the user changed; reload it", { revision: u.revision });
    const name = optStr(b, "name", { min: 1, max: 100 });
    const email = b.email === null ? null : optStr(b, "email", { max: 254, pattern: EMAIL });
    const status = optStr(b, "status", { pattern: /^(active|disabled)$/ }) as "active" | "disabled" | undefined;
    const roles = strList(b, "roles", { optional: true, max: 50 });
    if (roles) await checkRoles(c.env.DB, t.id, roles);
    const units = strList(b, "orgUnits", { optional: true, max: 50 });
    if (units) await checkUnits(c.env.DB, t.id, units);
    if (email && email.toLowerCase() !== (u.email ?? "").toLowerCase() && (await nameTaken(c.env.DB, t.id, [email], u.id))) throw conflict("a user signs in with this email already");
    const before = await userRoles(c.env.DB, t.id, u.id);
    const appsBefore = roles ? await appsAllowed(c.env.DB, t.id, await userPermissions(c.env.DB, t.id, u.id)) : [];
    if (status === "disabled" || roles !== undefined) {
      const wasAdmin = u.status === "active" && (await rolesAreAdmin(c.env.DB, t.id, before));
      const isAdmin = (status ?? u.status) === "active" && (await rolesAreAdmin(c.env.DB, t.id, roles ?? before));
      if (wasAdmin && !isAdmin && (await countAdmins(c.env.DB, t.id, { without: u.id })) === 0) throw conflict("the tenant needs at least one active administrator");
    }
    const writes = [
      stmt(
        c.env.DB,
        "UPDATE users SET name = coalesce(?, name), email = CASE WHEN ? THEN ? ELSE email END, status = coalesce(?, status), revision = revision + 1 WHERE tenant_id = ? AND id = ? AND revision = ?",
        name ?? null,
        email !== undefined ? 1 : 0,
        email ?? null,
        status ?? null,
        t.id,
        u.id,
        revision,
      ),
    ];
    if (roles) {
      writes.push(stmt(c.env.DB, "DELETE FROM user_roles WHERE tenant_id = ? AND user_id = ?", t.id, u.id));
      for (const r of roles) writes.push(stmt(c.env.DB, "INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES (?, ?, ?)", t.id, u.id, r));
    }
    if (units) {
      writes.push(stmt(c.env.DB, "DELETE FROM user_org_units WHERE tenant_id = ? AND user_id = ?", t.id, u.id));
      for (const o of units) writes.push(stmt(c.env.DB, "INSERT INTO user_org_units (tenant_id, user_id, unit_id) VALUES (?, ?, ?)", t.id, u.id, o));
    }
    await c.env.DB.batch(writes);
    if (status === "disabled" && u.status !== "disabled") {
      await endUserSessions(c.env.DB, t.id, u.id);
      await revokeRootstock(c, u.id);
      await endLive(c.env, t.id, { users: [u.id] }, "disabled");
    }
    let lostApps: string[] = [];
    if (roles && roles.join() !== before.join()) {
      lostApps = await revokeLostApps(c.env, t, u.id, appsBefore);
      await syncUserOfflineConsents(c.env, t, u.id);
      await publish(c.env, t.id, { to: { users: [u.id] }, event: "permissions.changed", data: { app: "*", granted: [], revoked: [] } });
    }
    await audit(c, t.id, { action: "user.update", target: { type: "user", id: u.id, label: name ?? u.name }, data: { ...(name ? { name } : {}), ...(status ? { status } : {}), ...(roles ? { roles, before } : {}), ...(lostApps.length ? { lostApps } : {}) } });
    return c.json(await adminUser(c.env.DB, (await getUser(c.env.DB, t.id, u.id))!));
  })
  .post("/:id/password", async (c) => {
    const b = object(await jsonBody(c));
    const t = c.get("tenant");
    const u = await mustExist(c, c.req.param("id"));
    const password = str(b, "password", { min: MIN_PASSWORD, max: 1024 });
    await run(c.env.DB, "UPDATE users SET password_hash = ?, must_change_password = 1, revision = revision + 1 WHERE tenant_id = ? AND id = ?", await hashPassword(password), t.id, u.id);
    await endUserSessions(c.env.DB, t.id, u.id);
    await revokeRootstock(c, u.id);
    await endLive(c.env, t.id, { users: [u.id] }, "password");
    await audit(c, t.id, { action: "user.password.reset", target: { type: "user", id: u.id, label: u.name } });
    return c.body(null, 204);
  })
  .delete("/:id", async (c) => {
    const t = c.get("tenant");
    const u = await mustExist(c, c.req.param("id"));
    if (u.id === c.get("user").id) throw conflict("you cannot delete yourself");
    const wasAdmin = u.status === "active" && (await rolesAreAdmin(c.env.DB, t.id, await userRoles(c.env.DB, t.id, u.id)));
    if (wasAdmin && (await countAdmins(c.env.DB, t.id, { without: u.id })) === 0) throw conflict("the tenant needs at least one active administrator");
    await revokeRootstock(c, u.id);
    const a = await adminClient(c.env, t);
    const purge = await a.purgeUser(u.id).catch((e) => ({ error: String((e as Error)?.message ?? e) }));
    await run(c.env.DB, "DELETE FROM users WHERE tenant_id = ? AND id = ?", t.id, u.id);
    await endLive(c.env, t.id, { users: [u.id] }, "disabled");
    await audit(c, t.id, { action: "user.delete", target: { type: "user", id: u.id, label: u.name }, data: { login: u.login, purge } });
    return c.body(null, 204);
  });

/**
 * Whether any of these names is already the login or the email of another user. A user signs in with either, so
 * the two share one namespace in a tenant.
 */
async function nameTaken(db: D1Database, tenantId: string, names: string[], except = ""): Promise<boolean> {
  for (const n of names) {
    const lower = n.toLowerCase();
    if (await first(db, "SELECT 1 FROM users WHERE tenant_id = ? AND id != ? AND (login = ? OR lower(email) = ?)", tenantId, except, lower, lower)) return true;
  }
  return false;
}

async function rolesAreAdmin(db: D1Database, tenantId: string, roles: string[]): Promise<boolean> {
  const rows = await all<{ id: string; permissions: string }>(db, "SELECT id, permissions FROM roles WHERE tenant_id = ?", tenantId);
  return rows.some((r) => roles.includes(r.id) && allows(JSON.parse(r.permissions) as string[], ADMIN_PERMISSION));
}
