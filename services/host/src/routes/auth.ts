import { Hono } from "hono";
import { audit } from "../audit.js";
import type { AppEnv, Ctx } from "../context.js";
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from "../crypto.js";
import { all, first, run, stmt } from "../db.js";
import { HttpError, invalid, unauthenticated } from "../errors.js";
import { isAdmin, jsonBody, loadUser } from "../middleware.js";
import { iso, tenantInfo, userInfo, userRolesAndPermissions, type UserRow } from "../model.js";
import { endSession, endUserSessions, startSession, currentSession } from "../session.js";
import { endLive } from "../hub/publish.js";
import { MIN_PASSWORD, object, str } from "../validate.js";

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60_000;
const FORGET_MS = 86_400_000;

export async function sessionBody(c: Ctx, expiresAt: number) {
  const t = c.get("tenant");
  const u = c.get("user");
  return {
    user: userInfo(t, u, c.get("roles")),
    tenant: tenantInfo(t),
    admin: isAdmin(c),
    mustChangePassword: u.must_change_password === 1,
    expiresAt: iso(expiresAt),
  };
}

type Lock = { failures: number; locked_until: number | null } | undefined;

/** The failures of a login; 429 while it is locked. Wrong passwords at sign-in and at a password change both count. */
async function checkLock(c: Ctx, tenantId: string, login: string, now: number): Promise<Lock> {
  const lock = await first<{ failures: number; locked_until: number | null }>(c.env.DB, "SELECT failures, locked_until FROM login_failures WHERE tenant_id = ? AND login = ?", tenantId, login);
  if (lock?.locked_until && lock.locked_until > now) {
    const retry = Math.ceil((lock.locked_until - now) / 1000);
    throw new HttpError(429, "E_RATE_LIMITED", "too many failed sign-ins; try again later", { retryAfter: retry }, { "retry-after": String(retry) });
  }
  return lock;
}

async function recordFailure(c: Ctx, tenantId: string, login: string, lock: Lock, now: number): Promise<void> {
  const failures = (lock?.failures ?? 0) + 1;
  await c.env.DB.batch([
    stmt(
      c.env.DB,
      "INSERT INTO login_failures (tenant_id, login, failures, locked_until, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (tenant_id, login) DO UPDATE SET failures = excluded.failures, locked_until = excluded.locked_until, updated_at = excluded.updated_at",
      tenantId,
      login,
      failures >= MAX_FAILURES ? 0 : failures,
      failures >= MAX_FAILURES ? now + LOCK_MS : null,
      now,
    ),
    // Rows of logins nobody tried for a day go, so that guessing names does not grow the table.
    stmt(c.env.DB, "DELETE FROM login_failures WHERE tenant_id = ? AND updated_at < ? AND (locked_until IS NULL OR locked_until < ?)", tenantId, now - FORGET_MS, now),
  ]);
}

export const authRoutes = new Hono<AppEnv>()
  .post("/login", async (c) => {
    const b = object(await jsonBody(c));
    const login = str(b, "login", { min: 1, max: 254 }).trim().toLowerCase();
    const password = str(b, "password", { min: 1, max: 1024 });
    const t = c.get("tenant");
    const now = Date.now();
    const lock = await checkLock(c, t.id, login, now);
    // The login name first; an email only when it names exactly one user.
    let u = await first<UserRow>(c.env.DB, "SELECT * FROM users WHERE tenant_id = ? AND login = ?", t.id, login);
    if (!u) {
      const byEmail = await all<UserRow>(c.env.DB, "SELECT * FROM users WHERE tenant_id = ? AND lower(email) = ? LIMIT 2", t.id, login);
      if (byEmail.length === 1) u = byEmail[0];
    }
    const ok = await verifyPassword(password, u?.password_hash ?? DUMMY_PASSWORD_HASH);
    if (!u || !ok || u.status !== "active") {
      await recordFailure(c, t.id, login, lock, now);
      throw unauthenticated("wrong login or password");
    }
    await run(c.env.DB, "DELETE FROM login_failures WHERE tenant_id = ? AND login = ?", t.id, login);
    await run(c.env.DB, "UPDATE users SET last_login_at = ? WHERE tenant_id = ? AND id = ?", now, t.id, u.id);
    const s = await startSession(c, t.id, u.id);
    c.set("user", u);
    c.set("sessionHash", s.hash);
    const r = await userRolesAndPermissions(c.env.DB, t.id, u.id);
    c.set("permissions", r.permissions);
    c.set("roles", r.roles);
    await audit(c, t.id, { action: "session.login" });
    return c.json(await sessionBody(c, s.expiresAt));
  })
  .post("/logout", async (c) => {
    const s = await currentSession(c, c.get("tenant").id);
    if (s) {
      await endSession(c, s.token_hash);
      await endLive(c.env, s.tenant_id, { sessions: [s.token_hash] }, "logout");
    }
    return c.body(null, 204);
  })
  .get("/session", async (c) => {
    const s = await currentSession(c, c.get("tenant").id);
    if (!s || !(await loadUser(c))) throw unauthenticated();
    return c.json(await sessionBody(c, s.expires_at));
  })
  .post("/password", async (c) => {
    if (!(await loadUser(c))) throw unauthenticated();
    const b = object(await jsonBody(c));
    const current = str(b, "current", { min: 1, max: 1024 });
    const next = str(b, "next", { min: MIN_PASSWORD, max: 1024 });
    const t = c.get("tenant");
    const u = c.get("user");
    const now = Date.now();
    const lock = await checkLock(c, t.id, u.login, now);
    if (!(await verifyPassword(current, u.password_hash))) {
      await recordFailure(c, t.id, u.login, lock, now);
      throw unauthenticated("the current password is wrong");
    }
    if (current === next) throw invalid("the new password must differ from the current one", [{ path: "next", message: "same as current" }]);
    await run(c.env.DB, "UPDATE users SET password_hash = ?, must_change_password = 0, revision = revision + 1 WHERE tenant_id = ? AND id = ?", await hashPassword(next), t.id, u.id);
    const ended = await endUserSessions(c.env.DB, t.id, u.id, c.get("sessionHash"));
    if (ended.length) await endLive(c.env, t.id, { sessions: ended }, "password");
    await audit(c, t.id, { action: "user.password.change", target: { type: "user", id: u.id, label: u.name } });
    return c.body(null, 204);
  });

