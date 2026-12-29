/*
 * The host API apps call with env.RS.host() (hostUrl = <origin>/host/v1): a Rootstock token with aud "host",
 * verified against Rootstock's published keys. The scopes are the host scopes the app's grant and the user's
 * ceiling both allow.
 */
import { Hono, type MiddlewareHandler } from "hono";
import { createHostVerifier, RootstockApiError, type HostVerifier } from "@graftweb/rootstock-host";
import { PERMISSION_REQUIRED, PLATFORM_APP } from "@bizsnap/sdk";
import type { AppEnv, Ctx } from "../context.js";
import { all, first } from "../db.js";
import { HttpError, notFound } from "../errors.js";
import { publish } from "../hub/publish.js";
import { getTenantRow, type UserRow } from "../model.js";
import { fetcherOf } from "../rootstock.js";
import { tenantIdOf } from "../tenant.js";

const verifiers = new Map<string, HostVerifier>();

const verify: MiddlewareHandler<AppEnv> = async (c, next) => {
  let v = verifiers.get(c.env.ROOTSTOCK_URL);
  if (!v) verifiers.set(c.env.ROOTSTOCK_URL, (v = createHostVerifier({ url: c.env.ROOTSTOCK_URL, fetch: fetcherOf(c.env) })));
  let call;
  try {
    call = await v.verifyRequest(c.req.raw);
  } catch (e) {
    if (e instanceof RootstockApiError) throw new HttpError(401, e.code, e.message);
    throw e;
  }
  // The token names its tenant; on tenant subdomains it must be this one.
  const here = c.env.TENANT_MODE === "subdomain" ? tenantIdOf(c.env, c.req.raw) : undefined;
  if (here !== undefined && here !== call.tenantId) throw new HttpError(401, "E_TOKEN_INVALID", "the token is for another tenant");
  const t = await getTenantRow(c.env.DB, call.tenantId);
  if (!t) throw new HttpError(401, "E_TOKEN_INVALID", "unknown tenant");
  c.set("tenant", t);
  c.set("hostCall", call);
  await next();
};

/** The host scope a request needs: for a user, a permission request the front end can show; else E_FORBIDDEN. */
function need(c: Ctx, scope: string): void {
  const call = c.get("hostCall");
  if (call.scopes.includes(scope)) return;
  if (call.userId) throw new HttpError(403, PERMISSION_REQUIRED, `needs host:${scope}`, undefined, undefined, { permissions: [`host:${scope}`] });
  throw new HttpError(403, "E_FORBIDDEN", `needs host:${scope}`);
}

async function directoryUser(db: D1Database, u: UserRow) {
  const units = (await all<{ unit_id: string }>(db, "SELECT unit_id FROM user_org_units WHERE tenant_id = ? AND user_id = ? ORDER BY unit_id", u.tenant_id, u.id)).map((r) => r.unit_id);
  return { id: u.id, name: u.name, ...(u.email ? { email: u.email } : {}), ...(u.avatar_url ? { avatarUrl: u.avatar_url } : {}), ...(units.length ? { orgUnits: units } : {}), status: u.status };
}

const EVENTS = new Set(["notification", "prefs.changed"]);

export const hostApiRoutes = new Hono<AppEnv>()
  .use("*", verify)
  .get("/users", async (c) => {
    need(c, "users.read");
    const t = c.get("tenant");
    const ids = c.req.query("ids");
    const limit = Math.min(100, Math.max(1, Number(c.req.query("limit")) || 20));
    let rows: UserRow[];
    let more = false;
    if (ids) {
      const list = ids.split(",").filter(Boolean).slice(0, 100);
      rows = list.length ? await all<UserRow>(c.env.DB, `SELECT * FROM users WHERE tenant_id = ? AND id IN (${list.map(() => "?").join(",")}) ORDER BY name`, t.id, ...list) : [];
    } else {
      const q = (c.req.query("q") ?? "").trim().toLowerCase().replace(/[%_]/g, "");
      const cursor = c.req.query("cursor") ?? "";
      const like = "%" + q + "%";
      const found = await all<UserRow>(c.env.DB, "SELECT * FROM users WHERE tenant_id = ? AND (lower(name) LIKE ? OR login LIKE ? OR lower(coalesce(email, '')) LIKE ?) AND login > ? ORDER BY login LIMIT ?", t.id, like, like, like, cursor, limit + 1);
      more = found.length > limit;
      rows = found.slice(0, limit);
    }
    const items = [];
    for (const u of rows) items.push(await directoryUser(c.env.DB, u));
    return c.json({ items, ...(more ? { cursor: rows[rows.length - 1]!.login } : {}) });
  })
  .get("/users/:id", async (c) => {
    need(c, "users.read");
    const u = await first<UserRow>(c.env.DB, "SELECT * FROM users WHERE tenant_id = ? AND id = ?", c.get("tenant").id, c.req.param("id"));
    if (!u) throw notFound("no such user");
    return c.json(await directoryUser(c.env.DB, u));
  })
  .get("/org-units", async (c) => {
    need(c, "org.read");
    const rows = await all<{ id: string; name: string; parent_id: string | null }>(c.env.DB, "SELECT id, name, parent_id FROM org_units WHERE tenant_id = ? ORDER BY name", c.get("tenant").id);
    return c.json({ items: rows.map((r) => ({ id: r.id, name: r.name, ...(r.parent_id ? { parentId: r.parent_id } : {}) })) });
  })
  .post("/push", async (c) => {
    need(c, "push");
    const call = c.get("hostCall");
    if (call.appId !== PLATFORM_APP || call.userId) throw new HttpError(403, "E_FORBIDDEN", "only the platform app pushes, with its own identity");
    const b = (await c.req.json().catch(() => null)) as { events?: unknown } | null;
    const events = Array.isArray(b?.events) ? b.events : null;
    if (!events || events.length > 500) throw new HttpError(400, "E_INVALID", "events: at most 500 { userId, event, data }");
    const out = [];
    for (const e of events as { userId?: unknown; event?: unknown; data?: unknown }[]) {
      if (typeof e?.userId !== "string" || typeof e.event !== "string" || !EVENTS.has(e.event)) throw new HttpError(400, "E_INVALID", "events: { userId, event: notification | prefs.changed, data }");
      out.push({ to: { users: [e.userId] }, event: e.event, data: e.data ?? null });
    }
    await publish(c.env, c.get("tenant").id, ...out);
    return c.body(null, 202);
  });
