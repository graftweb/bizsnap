import type { MiddlewareHandler } from "hono";
import type { AppEnv, Ctx } from "./context.js";
import { HttpError, forbidden, notFound, unauthenticated } from "./errors.js";
import { first, reads, stmt } from "./db.js";
import { getUser, rolesFrom, userRolesAndPermissions, type TenantRow, type UserRow } from "./model.js";
import { allows, ADMIN_PERMISSION } from "./rbac.js";
import { cookieHash, currentSession, type SessionRow } from "./session.js";
import { tenantIdOf } from "./tenant.js";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * The request's tenant. With a session cookie, the session, its user and their roles come in the same round trip to
 * D1: they are what nearly every request needs next.
 */
export const tenant: MiddlewareHandler<AppEnv> = async (c, next) => {
  const id = tenantIdOf(c.env, c.req.raw);
  if (!id) throw notFound("no such tenant");
  const hash = await cookieHash(c);
  if (!hash) {
    const t = await first<TenantRow>(c.env.DB, "SELECT * FROM tenants WHERE id = ?", id);
    if (!t) throw notFound("no such tenant");
    c.set("tenant", t);
  } else {
    const db = c.env.DB;
    const [tenants, sessions, users, roles] = await reads(db, [
      stmt(db, "SELECT * FROM tenants WHERE id = ?", id),
      stmt(db, "SELECT * FROM sessions WHERE token_hash = ? AND tenant_id = ?", hash, id),
      stmt(db, "SELECT u.* FROM sessions s JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.user_id WHERE s.token_hash = ? AND s.tenant_id = ?", hash, id),
      stmt(db, "SELECT ur.role_id, r.permissions FROM sessions s JOIN user_roles ur ON ur.tenant_id = s.tenant_id AND ur.user_id = s.user_id LEFT JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id WHERE s.token_hash = ? AND s.tenant_id = ? ORDER BY ur.role_id", hash, id),
    ]);
    const t = tenants![0] as TenantRow | undefined;
    if (!t) throw notFound("no such tenant");
    c.set("tenant", t);
    c.set("auth", { hash, session: sessions![0] as SessionRow | undefined, user: users![0] as UserRow | undefined, ...rolesFrom(roles as { role_id: string; permissions: string | null }[]) });
  }
  await next();
};

/** Cookie-authenticated writes must come from the Shell's own origin, as JSON (or a package upload). */
export const csrf: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!SAFE.has(c.req.method)) {
    const origin = c.req.header("origin");
    const allowed = [new URL(c.req.url).origin, ...(c.env.SHELL_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean)];
    if (!origin || !allowed.includes(origin)) throw new HttpError(403, "E_CSRF", "the request must come from the Shell's origin");
    const type = (c.req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    const body = c.req.header("content-length") !== "0" && c.req.raw.body !== null;
    if (body && type !== "application/json" && type !== "application/octet-stream") throw new HttpError(403, "E_CSRF", "the request body must be application/json");
  }
  await next();
};

/** Loads the user of the session cookie, if any. */
export async function loadUser(c: Ctx): Promise<boolean> {
  const t = c.get("tenant");
  const s = await currentSession(c, t.id);
  if (!s) return false;
  const pre = c.get("auth");
  const u = pre ? pre.user : await getUser(c.env.DB, t.id, s.user_id);
  if (!u || u.status !== "active") return false;
  const r = pre ?? (await userRolesAndPermissions(c.env.DB, t.id, u.id));
  c.set("user", u);
  c.set("sessionHash", s.token_hash);
  c.set("permissions", r.permissions);
  c.set("roles", r.roles);
  return true;
}

/** A signed-in user who does not have to change their password first. */
export const authed: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!(await loadUser(c))) throw unauthenticated();
  if (c.get("user").must_change_password) throw new HttpError(403, "E_PASSWORD_CHANGE_REQUIRED", "change the password first (POST /api/auth/password)");
  await next();
};

export const isAdmin = (c: Ctx) => allows(c.get("permissions"), ADMIN_PERMISSION);

export const admin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!isAdmin(c)) throw forbidden("this needs the administrator permission");
  await next();
};

export async function jsonBody(c: Ctx): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new HttpError(400, "E_INVALID", "the body is not valid JSON");
  }
}
