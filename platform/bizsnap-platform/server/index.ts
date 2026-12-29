/*
 * bizsnap.platform: notifications, the business audit log and user preferences, for the Shell and every app.
 * The gateway has already established who calls (ctx.principal); this worker never trusts a caller's own claim of
 * who it is.
 */
import { defineWorker, hasScope, requireUser, router, RootstockError, type WorkerContext } from "@graftweb/rootstock";
import type { Principal, SqlValue } from "@graftweb/rootstock";
import { permissionRequired, PLATFORM_APP } from "@bizsnap/sdk";
import type { Env } from "../rootstock-env";

const MAX_RECIPIENTS = 100;
const MAX_JSON = 64 * 1024;
const MAX_AUDIT_DATA = 8 * 1024;
const KEEP_NOTIFICATIONS_MS = 90 * 86_400_000;
const PREF_KEY = /^[a-z][a-z0-9.-]{0,63}$/;
const ACTION = /^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+$/;
const LEVELS = new Set(["info", "success", "warning", "error"]);

/**
 * The scope a request needs. When an app calls for a user and lacks it, the answer asks for the delegated
 * permission (the Shell shows the user a dialog); otherwise it is a plain E_FORBIDDEN.
 */
function need(ctx: WorkerContext, scope: string): Response | undefined {
  const p = ctx.principal;
  if (hasScope(p, scope)) return undefined;
  if ((p.kind === "client" || p.kind === "user-delegated") && p.appId && p.appId !== PLATFORM_APP) {
    return Response.json(permissionRequired([`app:${PLATFORM_APP}:${scope}`]), { status: 403 });
  }
  throw new RootstockError("E_FORBIDDEN", "needs " + scope, { missing: [scope] });
}

function hostOnly(ctx: WorkerContext): void {
  if (ctx.principal.kind !== "host") throw new RootstockError("E_FORBIDDEN", "only the host backend may do this");
}

async function body(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > MAX_JSON * 2) throw new RootstockError("E_PAYLOAD_TOO_LARGE", "the body is too large");
  try {
    const v = JSON.parse(text);
    if (typeof v === "object" && v !== null && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // below
  }
  throw new RootstockError("E_REQUEST_INVALID", "the body must be a JSON object");
}

function str(b: Record<string, unknown>, key: string, max: number, optional: true): string | undefined;
function str(b: Record<string, unknown>, key: string, max: number, optional?: false): string;
function str(b: Record<string, unknown>, key: string, max: number, optional = false): string | undefined {
  const v = b[key];
  if (v === undefined && optional) return undefined;
  if (typeof v !== "string" || v.length === 0 || v.length > max) throw new RootstockError("E_REQUEST_INVALID", `${key}: a string of 1–${max} characters`, { field: key });
  return v;
}

const claimName = (p: Principal) => (typeof p.claims?.name === "string" ? p.claims.name : undefined);
const claimRoles = (p: Principal) => (Array.isArray(p.claims?.roles) ? p.claims.roles.filter((r): r is string => typeof r === "string") : []);
const limitOf = (url: URL, max = 200) => Math.min(max, Math.max(1, Number(url.searchParams.get("limit")) || 50));

interface NotificationRow {
  id: string;
  user_id: string;
  app_id: string | null;
  title: string;
  body: string | null;
  path: string | null;
  level: string;
  created_at: number;
  read_at: number | null;
}

const notificationOut = (n: NotificationRow) => ({
  id: n.id,
  title: n.title,
  ...(n.body ? { body: n.body } : {}),
  ...(n.path ? { path: n.path } : {}),
  level: n.level,
  appId: n.app_id ?? PLATFORM_APP,
  createdAt: new Date(n.created_at).toISOString(),
  read: n.read_at !== null,
});

const api = router<Env>()
  // ---- notifications ----
  .post("/notify", async (request, env, ctx) => {
    const denied = need(ctx, "notify.send");
    if (denied) return denied;
    const b = await body(request);
    const to = b.to;
    if (!Array.isArray(to) || to.length === 0 || to.length > MAX_RECIPIENTS || !to.every((u) => typeof u === "string" && u.length > 0 && u.length <= 128)) {
      throw new RootstockError("E_REQUEST_INVALID", `to: 1–${MAX_RECIPIENTS} user ids`, { field: "to" });
    }
    const title = str(b, "title", 200);
    const text = str(b, "body", 2000, true);
    const path = str(b, "path", 2000, true);
    if (path !== undefined && !path.startsWith("/")) throw new RootstockError("E_REQUEST_INVALID", "path: a Shell path starting with /", { field: "path" });
    const level = b.level === undefined ? "info" : String(b.level);
    if (!LEVELS.has(level)) throw new RootstockError("E_REQUEST_INVALID", "level: info, success, warning or error", { field: "level" });
    const dedupKey = str(b, "dedupKey", 200, true);
    const p = ctx.principal;
    const appId = p.appId ?? null;
    const now = Date.now();
    const recipients = [...new Set(to as string[])];
    const rows = recipients.map((userId) => ({ id: crypto.randomUUID(), userId }));
    const results = await env.DB.batch(
      rows.map((r) =>
        env.DB.prepare("INSERT OR IGNORE INTO notifications (id, user_id, app_id, sender_user_id, title, body, path, level, dedup_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id").bind(
          r.id,
          r.userId,
          appId,
          p.userId ?? null,
          title,
          text ?? null,
          path ?? null,
          level,
          dedupKey ?? null,
          now,
        ),
      ),
    );
    const created = rows.filter((_, i) => (results[i]?.results.length ?? 0) > 0);
    if (created.length) {
      const events = created.map((r) => ({ userId: r.userId, event: "notification", data: notificationOut({ id: r.id, user_id: r.userId, app_id: appId, title, body: text ?? null, path: path ?? null, level, created_at: now, read_at: null }) }));
      // Live delivery is the host's (SSE); a failure only delays it until the inbox is read.
      ctx.waitUntil(
        env.RS.host({ as: "app" })
          .fetch("/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ events }) })
          .then((res) => {
            if (!res.ok) console.warn("push failed", res.status);
          })
          .catch((e) => console.warn("push failed", String(e))),
      );
    }
    return Response.json({ ids: created.map((r) => r.id) }, { status: 202 });
  })
  .get("/inbox", async (request, env, ctx) => {
    const denied = need(ctx, "inbox.read");
    if (denied) return denied;
    const userId = requireUser(ctx);
    const url = new URL(request.url);
    const limit = limitOf(url, 100);
    const unread = url.searchParams.get("unread") === "1" || url.searchParams.get("unread") === "true";
    const cursor = Number(url.searchParams.get("cursor")) || Number.MAX_SAFE_INTEGER;
    // One round trip to the database for both.
    const [list, unreadCount] = await env.DB.batch([
      env.DB.prepare(`SELECT * FROM notifications WHERE user_id = ? AND created_at < ?${unread ? " AND read_at IS NULL" : ""} ORDER BY created_at DESC, id LIMIT ?`).bind(userId, cursor, limit + 1),
      env.DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL").bind(userId),
    ]);
    const results = list!.results as unknown as NotificationRow[];
    const count = (unreadCount!.results[0] as { n: number } | undefined)?.n;
    const page = results.slice(0, limit);
    return Response.json({ items: page.map(notificationOut), unread: count ?? 0, ...(results.length > limit ? { cursor: String(page[page.length - 1]!.created_at) } : {}) });
  })
  .post("/inbox/read", async (request, env, ctx) => {
    const denied = need(ctx, "inbox.read");
    if (denied) return denied;
    const userId = requireUser(ctx);
    const b = await body(request);
    const now = Date.now();
    if (b.all === true) await env.DB.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL").bind(now, userId).run();
    else {
      const ids = b.ids;
      if (!Array.isArray(ids) || ids.length > 500 || !ids.every((x) => typeof x === "string")) throw new RootstockError("E_REQUEST_INVALID", "ids: notification ids, or all: true");
      if (ids.length) await env.DB.batch(ids.map((id) => env.DB.prepare("UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL").bind(now, id, userId)));
    }
    return new Response(null, { status: 204 });
  })
  .delete("/inbox/:id", async (_request, env, ctx) => {
    const denied = need(ctx, "inbox.read");
    if (denied) return denied;
    await env.DB.prepare("DELETE FROM notifications WHERE id = ? AND user_id = ?").bind(ctx.params.id!, requireUser(ctx)).run();
    return new Response(null, { status: 204 });
  })
  // ---- business audit ----
  .post("/audit", async (request, env, ctx) => {
    const denied = need(ctx, "audit.write");
    if (denied) return denied;
    const b = await body(request);
    const action = str(b, "action", 100);
    if (!ACTION.test(action)) throw new RootstockError("E_REQUEST_INVALID", 'action: "<object>.<verb>", lowercase', { field: "action" });
    let target: { type: string; id: string; label?: string } | undefined;
    if (b.target !== undefined) {
      const t = b.target as Record<string, unknown>;
      if (typeof t !== "object" || t === null) throw new RootstockError("E_REQUEST_INVALID", "target: { type, id, label? }", { field: "target" });
      target = { type: str(t, "type", 64), id: str(t, "id", 256), ...(t.label !== undefined ? { label: str(t, "label", 256) } : {}) };
    }
    const data = b.data === undefined ? undefined : JSON.stringify(b.data);
    if (data !== undefined && (typeof b.data !== "object" || b.data === null || Array.isArray(b.data) || data.length > MAX_AUDIT_DATA)) throw new RootstockError("E_REQUEST_INVALID", "data: a JSON object of at most 8 KiB", { field: "data" });
    const p = ctx.principal;
    const row = await env.DB.prepare(
      "INSERT INTO audit (at, action, actor_kind, user_id, user_name, app_id, chain, target_type, target_id, target_label, data, request_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
      .bind(Date.now(), action, p.kind, p.userId ?? null, claimName(p) ?? null, p.appId ?? null, p.chain?.length ? JSON.stringify(p.chain) : null, target?.type ?? null, target?.id ?? null, target?.label ?? null, data ?? null, p.requestId)
      .first<{ id: number }>();
    return Response.json({ id: String(row!.id) }, { status: 201 });
  })
  .get("/audit", async (request, env, ctx) => {
    hostOnly(ctx);
    const url = new URL(request.url);
    const limit = limitOf(url);
    const where: string[] = [];
    const args: SqlValue[] = [];
    const add = (sql: string, v: SqlValue | undefined) => {
      if (v === undefined || v === null || v === "") return;
      where.push(sql);
      args.push(v);
    };
    add("action = ?", url.searchParams.get("action"));
    add("app_id = ?", url.searchParams.get("app"));
    add("user_id = ?", url.searchParams.get("actor"));
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    add("at >= ?", from ? Date.parse(from) : undefined);
    add("at < ?", to ? Date.parse(to) : undefined);
    const cursor = url.searchParams.get("cursor");
    add("id < ?", cursor ? Number(cursor) : undefined);
    const { results } = await env.DB.prepare(`SELECT * FROM audit${where.length ? " WHERE " + where.join(" AND ") : ""} ORDER BY id DESC LIMIT ?`).bind(...args, limit + 1).all<Record<string, SqlValue>>();
    const page = results.slice(0, limit);
    return Response.json({
      items: page.map((r) => ({
        id: String(r.id),
        at: new Date(Number(r.at)).toISOString(),
        source: "business",
        action: r.action,
        actor: r.user_id ? { type: "user", id: r.user_id, ...(r.user_name ? { name: r.user_name } : {}) } : { type: "app", id: r.app_id },
        ...(r.app_id ? { appId: r.app_id } : {}),
        ...(r.chain ? { chain: JSON.parse(String(r.chain)) } : {}),
        ...(r.target_type ? { target: { type: r.target_type, id: r.target_id, ...(r.target_label ? { label: r.target_label } : {}) } } : {}),
        ...(r.data ? { data: JSON.parse(String(r.data)) } : {}),
      })),
      ...(results.length > limit ? { cursor: String(page[page.length - 1]!.id) } : {}),
    });
  })
  // ---- preferences ----
  .get("/prefs", async (_request, env, ctx) => {
    const denied = need(ctx, "prefs.self");
    if (denied) return denied;
    const { results } = await env.DB.prepare("SELECT key, value, revision, updated_at FROM prefs WHERE user_id = ? ORDER BY key").bind(requireUser(ctx)).all<{ key: string; value: string; revision: number; updated_at: number }>();
    return Response.json({ items: results.map((r) => ({ key: r.key, value: JSON.parse(r.value), revision: r.revision, updatedAt: new Date(r.updated_at).toISOString() })) });
  })
  .get("/prefs/defaults", async (request, env, ctx) => {
    const denied = need(ctx, "prefs.self");
    if (denied) return denied;
    const key = new URL(request.url).searchParams.get("key");
    const roles = ["", ...claimRoles(ctx.principal)];
    const { results } = await env.DB.prepare(`SELECT key, role, value, updated_at FROM defaults WHERE role IN (${roles.map(() => "?").join(",")})${key ? " AND key = ?" : ""} ORDER BY key, role`).bind(...roles, ...(key ? [key] : [])).all<{ key: string; role: string; value: string; updated_at: number }>();
    return Response.json({ items: results.map((r) => ({ key: r.key, ...(r.role ? { role: r.role } : {}), value: JSON.parse(r.value), updatedAt: new Date(r.updated_at).toISOString() })) });
  })
  .put("/prefs/:key", async (request, env, ctx) => {
    const denied = need(ctx, "prefs.self");
    if (denied) return denied;
    const userId = requireUser(ctx);
    const key = ctx.params.key!;
    if (!PREF_KEY.test(key)) throw new RootstockError("E_REQUEST_INVALID", "not a preference key", { field: "key" });
    const b = await body(request);
    if (!("value" in b)) throw new RootstockError("E_REQUEST_INVALID", "value is required", { field: "value" });
    const value = JSON.stringify(b.value);
    if (value.length > MAX_JSON) throw new RootstockError("E_PAYLOAD_TOO_LARGE", "a preference is at most 64 KiB");
    const now = Date.now();
    const cur = await env.DB.prepare("SELECT revision FROM prefs WHERE user_id = ? AND key = ?").bind(userId, key).first<number>("revision");
    if (b.revision !== undefined && b.revision !== (cur ?? 0)) throw new RootstockError("E_CONFLICT", "the preference changed; reload it", { revision: cur ?? 0 });
    const revision = (cur ?? 0) + 1;
    const res = await env.DB.prepare(
      "INSERT INTO prefs (user_id, key, value, revision, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value, revision = excluded.revision, updated_at = excluded.updated_at WHERE prefs.revision = ?",
    )
      .bind(userId, key, value, revision, now, cur ?? 0)
      .run();
    if (res.meta.changes === 0) throw new RootstockError("E_CONFLICT", "the preference changed; reload it");
    return Response.json({ key, value: b.value, revision, updatedAt: new Date(now).toISOString() });
  })
  .delete("/prefs/:key", async (_request, env, ctx) => {
    const denied = need(ctx, "prefs.self");
    if (denied) return denied;
    await env.DB.prepare("DELETE FROM prefs WHERE user_id = ? AND key = ?").bind(requireUser(ctx), ctx.params.key!).run();
    return new Response(null, { status: 204 });
  })
  .get("/defaults", async (_request, env, ctx) => {
    hostOnly(ctx);
    const { results } = await env.DB.prepare("SELECT key, role, value, updated_at FROM defaults ORDER BY key, role").all<{ key: string; role: string; value: string; updated_at: number }>();
    return Response.json({ items: results.map((r) => ({ key: r.key, ...(r.role ? { role: r.role } : {}), value: JSON.parse(r.value), updatedAt: new Date(r.updated_at).toISOString() })) });
  })
  .put("/defaults/:key", async (request, env, ctx) => {
    hostOnly(ctx);
    const key = ctx.params.key!;
    if (!PREF_KEY.test(key)) throw new RootstockError("E_REQUEST_INVALID", "not a preference key", { field: "key" });
    const b = await body(request);
    const role = b.role === undefined || b.role === null ? "" : str(b, "role", 64);
    const value = JSON.stringify(b.value);
    if (b.value === undefined || value.length > MAX_JSON) throw new RootstockError("E_REQUEST_INVALID", "value: JSON of at most 64 KiB", { field: "value" });
    await env.DB.prepare("INSERT INTO defaults (key, role, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (key, role) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(key, role, value, Date.now()).run();
    return new Response(null, { status: 204 });
  })
  .delete("/defaults/:key", async (request, env, ctx) => {
    hostOnly(ctx);
    const role = new URL(request.url).searchParams.get("role") ?? "";
    await env.DB.prepare("DELETE FROM defaults WHERE key = ? AND role = ?").bind(ctx.params.key!, role).run();
    return new Response(null, { status: 204 });
  });

export default defineWorker<Env>({
  fetch: api.fetch,
  async scheduled(_event, env) {
    await env.DB.prepare("DELETE FROM notifications WHERE created_at < ?").bind(Date.now() - KEEP_NOTIFICATIONS_MS).run();
  },
  async health(_event, env) {
    await env.DB.prepare("SELECT 1").first();
  },
  async purgeUser(event, env) {
    // The audit log is kept: it records what was done, which outlives the account.
    await env.DB.batch([env.DB.prepare("DELETE FROM notifications WHERE user_id = ?").bind(event.userId), env.DB.prepare("DELETE FROM prefs WHERE user_id = ?").bind(event.userId)]);
  },
});
