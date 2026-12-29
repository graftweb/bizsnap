import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Ctx } from "./context.js";
import { randomToken, sha256Hex } from "./crypto.js";
import { all, first, run } from "./db.js";

const DAY = 86_400_000;
export const SESSION_IDLE_MS = 7 * DAY;
export const SESSION_MAX_MS = 30 * DAY;
/** last_seen_at is written at most this often. */
const TOUCH_MS = 5 * 60_000;

const secure = (c: Ctx) => new URL(c.req.url).protocol === "https:";
export const cookieName = (c: Ctx) => (secure(c) ? "__Host-bizsnap_session" : "bizsnap_session");

export interface SessionRow {
  token_hash: string;
  tenant_id: string;
  user_id: string;
  created_at: number;
  last_seen_at: number;
  expires_at: number;
}

export async function startSession(c: Ctx, tenantId: string, userId: string): Promise<{ hash: string; expiresAt: number }> {
  const token = randomToken();
  const hash = await sha256Hex(token);
  const now = Date.now();
  const expiresAt = Math.min(now + SESSION_IDLE_MS, now + SESSION_MAX_MS);
  await run(c.env.DB, "INSERT INTO sessions (token_hash, tenant_id, user_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)", hash, tenantId, userId, now, now, expiresAt);
  setCookie(c, cookieName(c), token, { httpOnly: true, secure: secure(c), sameSite: "Lax", path: "/", maxAge: Math.floor(SESSION_MAX_MS / 1000) });
  return { hash, expiresAt };
}

/** The hash of the request's session cookie, if it has one. */
export async function cookieHash(c: Ctx): Promise<string | undefined> {
  const token = getCookie(c, cookieName(c));
  return token ? sha256Hex(token) : undefined;
}

/** The session of the request's cookie, if it is valid for this tenant; slides its expiry. */
export async function currentSession(c: Ctx, tenantId: string): Promise<SessionRow | undefined> {
  const pre = c.get("auth");
  const hash = pre?.hash ?? (await cookieHash(c));
  if (!hash) return undefined;
  const s = pre ? pre.session : await first<SessionRow>(c.env.DB, "SELECT * FROM sessions WHERE token_hash = ?", hash);
  const now = Date.now();
  if (!s || s.tenant_id !== tenantId) return undefined;
  if (s.expires_at <= now) {
    await run(c.env.DB, "DELETE FROM sessions WHERE token_hash = ?", hash);
    return undefined;
  }
  if (now - s.last_seen_at > TOUCH_MS) {
    s.last_seen_at = now;
    s.expires_at = Math.min(now + SESSION_IDLE_MS, s.created_at + SESSION_MAX_MS);
    // The answer does not wait for the write.
    later(c, run(c.env.DB, "UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?", s.last_seen_at, s.expires_at, hash));
  }
  return s;
}

/** Work the response does not wait for: after it, when the runtime offers that, or now. */
export function later(c: Ctx, p: Promise<unknown>): void {
  const done = p.catch((e) => console.error("background write failed", e));
  try {
    c.executionCtx.waitUntil(done);
  } catch {
    // No execution context (tests): the promise runs on its own.
  }
}

export async function endSession(c: Ctx, hash: string): Promise<void> {
  await run(c.env.DB, "DELETE FROM sessions WHERE token_hash = ?", hash);
  deleteCookie(c, cookieName(c), { path: "/", secure: secure(c) });
}

/** Ends every session of a user, except one; resolves with the ended sessions' hashes. */
export async function endUserSessions(db: D1Database, tenantId: string, userId: string, except?: string): Promise<string[]> {
  const rows = await all<{ token_hash: string }>(db, "DELETE FROM sessions WHERE tenant_id = ? AND user_id = ? AND token_hash != ? RETURNING token_hash", tenantId, userId, except ?? "");
  return rows.map((r) => r.token_hash);
}
