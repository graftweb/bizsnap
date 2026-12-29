import type { MiddlewareHandler } from "hono";
import type { AppEnv, Ctx } from "./context.js";
import { HttpError, forbidden, unauthenticated } from "./errors.js";
import { getUser, userPermissions } from "./model.js";
import { allows, ADMIN_PERMISSION } from "./rbac.js";
import { currentSession } from "./session.js";
import { loadTenant } from "./tenant.js";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

export const tenant: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("tenant", await loadTenant(c.env, c.req.raw));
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
  const u = await getUser(c.env.DB, t.id, s.user_id);
  if (!u || u.status !== "active") return false;
  c.set("user", u);
  c.set("sessionHash", s.token_hash);
  c.set("permissions", await userPermissions(c.env.DB, t.id, u.id));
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
