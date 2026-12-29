import { Hono } from "hono";
import type { Localized } from "@bizsnap/manifest";
import type { AuditActor } from "@graftweb/rootstock-protocol";
import { audit } from "../audit.js";
import type { AppEnv } from "../context.js";
import { all, json, run } from "../db.js";
import { HttpError, invalid } from "../errors.js";
import { admin, authed, jsonBody } from "../middleware.js";
import { getTenantRow, iso, tenantInfo, tenantSettings, type TenantSettings } from "../model.js";
import { ADMIN_PERMISSION } from "../rbac.js";
import { adminClient, asHost, call } from "../rootstock.js";
import { PLATFORM_APP } from "@bizsnap/sdk";
import { isTimeZone } from "./me.js";
import { int, object, optStr } from "../validate.js";

interface AuditRow {
  id: number;
  at: number;
  action: string;
  actor_type: string;
  actor_id: string | null;
  actor_name: string | null;
  app_id: string | null;
  target: string | null;
  data: string | null;
  ip: string | null;
}

const limitOf = (v: string | undefined) => Math.min(200, Math.max(1, Number(v) || 50));
const timeOf = (v: string | undefined) => {
  if (!v) return undefined;
  const t = Date.parse(v);
  if (Number.isNaN(t)) throw invalid("from and to are ISO 8601 times");
  return t;
};

const PREF_KEY = /^[a-z][a-z0-9.-]{0,63}$/;

/** The platform app's answer, passed on; its errors as 502. */
async function relay(res: Response): Promise<Response> {
  if (res.status === 204) return new Response(null, { status: 204 });
  if (!res.ok) throw new HttpError(502, "E_UPSTREAM", "the platform app refused: HTTP " + res.status, { status: res.status, body: await res.text().catch(() => "") });
  return new Response(res.body, { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } });
}

export const adminMiscRoutes = new Hono<AppEnv>()
  .use("*", authed, admin)
  .get("/defaults", async (c) => relay(await asHost(c.env, c.get("tenant"), PLATFORM_APP, "/defaults")))
  .put("/defaults/:key", async (c) => {
    const key = c.req.param("key");
    if (!PREF_KEY.test(key)) throw invalid("not a preference key");
    const b = object(await jsonBody(c));
    const res = await relay(await asHost(c.env, c.get("tenant"), PLATFORM_APP, "/defaults/" + key, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ role: b.role ?? null, value: b.value }) }));
    await audit(c, c.get("tenant").id, { action: "defaults.put", target: { type: "preference", id: key }, data: { role: b.role ?? null } });
    return res;
  })
  .delete("/defaults/:key", async (c) => {
    const key = c.req.param("key");
    if (!PREF_KEY.test(key)) throw invalid("not a preference key");
    const role = c.req.query("role") ?? "";
    const res = await relay(await asHost(c.env, c.get("tenant"), PLATFORM_APP, "/defaults/" + key + "?role=" + encodeURIComponent(role), { method: "DELETE" }));
    await audit(c, c.get("tenant").id, { action: "defaults.delete", target: { type: "preference", id: key }, data: { role } });
    return res;
  })
  .get("/permissions", async (c) => {
    const apps = await all<{ app_id: string; name: string | null; scopes: string }>(c.env.DB, "SELECT app_id, name, scopes FROM apps WHERE tenant_id = ? AND has_back_end = 1 ORDER BY app_id", c.get("tenant").id);
    const items: { permission: string; app?: string; description?: Localized }[] = [{ permission: ADMIN_PERMISSION, description: { "zh-CN": "管理后台", en: "Administration" } }];
    for (const a of apps) {
      items.push({ permission: `app:${a.app_id}:*`, app: a.app_id, description: { "zh-CN": "全部功能", en: "Everything" } });
      for (const [scope, d] of Object.entries(json<Record<string, { description?: Localized }>>(a.scopes, {}))) items.push({ permission: `app:${a.app_id}:${scope}`, app: a.app_id, ...(d.description ? { description: d.description } : {}) });
    }
    return c.json({ items });
  })
  .get("/tenant", (c) => {
    const t = c.get("tenant");
    return c.json({ ...tenantInfo(t), settings: tenantSettings(t) });
  })
  .patch("/tenant", async (c) => {
    const b = object(await jsonBody(c));
    const t = c.get("tenant");
    const name = optStr(b, "name", { min: 1, max: 100 });
    const logoUrl = b.logoUrl === null ? null : optStr(b, "logoUrl", { max: 2000, pattern: /^(https:\/\/|\/)/ });
    const brandColor = b.brandColor === null ? null : optStr(b, "brandColor", { max: 64, pattern: /^(#[0-9a-fA-F]{6}|oklch\([0-9.%\s/]+\))$/ });
    let settings: TenantSettings | undefined;
    if (b.settings !== undefined) {
      const s = object(b.settings);
      const cur = tenantSettings(t);
      const defaultLocale = optStr(s, "defaultLocale", { max: 35, pattern: /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/ }) ?? cur.defaultLocale;
      const defaultTimeZone = optStr(s, "defaultTimeZone", { max: 64 }) ?? cur.defaultTimeZone;
      if (!isTimeZone(defaultTimeZone)) throw invalid("defaultTimeZone is not an IANA time zone");
      const tokenTtlSeconds = int(s, "tokenTtlSeconds", { optional: true, min: 30, max: 600 }) ?? cur.tokenTtlSeconds;
      settings = { defaultLocale, defaultTimeZone, tokenTtlSeconds };
      if (tokenTtlSeconds !== cur.tokenTtlSeconds) await call((await adminClient(c.env, t)).putPolicy({ accessTokenTtlSeconds: tokenTtlSeconds }));
    }
    await run(
      c.env.DB,
      "UPDATE tenants SET name = coalesce(?, name), logo_url = CASE WHEN ? THEN ? ELSE logo_url END, brand_color = CASE WHEN ? THEN ? ELSE brand_color END, settings = coalesce(?, settings) WHERE id = ?",
      name ?? null,
      logoUrl !== undefined ? 1 : 0,
      logoUrl ?? null,
      brandColor !== undefined ? 1 : 0,
      brandColor ?? null,
      settings ? JSON.stringify(settings) : null,
      t.id,
    );
    await audit(c, t.id, { action: "tenant.update", data: { ...(name ? { name } : {}), ...(settings ? { settings } : {}) } });
    const next = (await getTenantRow(c.env.DB, t.id))!;
    return c.json({ ...tenantInfo(next), settings: tenantSettings(next) });
  })
  .get("/audit", async (c) => {
    const t = c.get("tenant");
    const source = c.req.query("source") ?? "host";
    const limit = limitOf(c.req.query("limit"));
    const cursor = c.req.query("cursor");
    if (source === "platform") {
      const page = await call((await adminClient(c.env, t)).listAudit({ limit, ...(cursor ? { before: cursor } : {}), ...(c.req.query("app") ? { appId: c.req.query("app")! } : {}), ...(c.req.query("action") ? { action: c.req.query("action")! } : {}) }));
      // Entries an app wrote with env.RS.audit name it as the actor: shown by its name, while it is installed.
      const writers = [...new Set(page.items.flatMap((e) => (e.actor.kind === "app" ? [e.actor.appId] : [])))];
      const names = new Map(
        writers.length
          ? (await all<{ app_id: string; name: string }>(c.env.DB, `SELECT app_id, name FROM apps WHERE tenant_id = ? AND app_id IN (${writers.map(() => "?").join(", ")})`, t.id, ...writers)).map((r) => [r.app_id, json<Localized>(r.name, r.name)])
          : [],
      );
      const actorOf = (a: AuditActor) => {
        switch (a.kind) {
          case "operator":
            return { type: "operator" as const };
          case "platform":
            return { type: "system" as const, name: "rootstock" };
          case "app": {
            const name = names.get(a.appId);
            return { type: "app" as const, id: a.appId, ...(name ? { name } : {}) };
          }
          case "tenant-key":
            return { type: "system" as const, name: "host" };
          case "admin-key":
            return { type: "system" as const, name: "admin-key" };
          default: {
            // A kind of a newer Rootstock: a type error here until it is mapped, its name meanwhile.
            const unknown: never = a;
            return { type: "system" as const, name: String((unknown as { kind: string }).kind) };
          }
        }
      };
      const items = [...page.items].reverse().map((e) => ({
        id: e.id,
        at: iso(e.occurredAt),
        source: "platform" as const,
        action: e.action,
        actor: actorOf(e.actor),
        ...(e.actor.kind === "app" && e.actor.chain?.length ? { chain: e.actor.chain } : {}),
        ...(e.appId ? { appId: e.appId } : {}),
        ...(e.target ? { target: { type: "rootstock", id: e.target } } : {}),
        ...(e.detail ? { data: e.detail } : {}),
        ...(e.ip ? { ip: e.ip } : {}),
      }));
      return c.json({ items, ...(page.items.length === limit && page.items[0] ? { cursor: page.items[0].id } : {}) });
    }
    if (source === "business") {
      const q = new URLSearchParams({ limit: String(limit) });
      for (const k of ["action", "app", "actor", "from", "to", "cursor"]) {
        const v = c.req.query(k);
        if (v) q.set(k, v);
      }
      const res = await asHost(c.env, t, PLATFORM_APP, "/audit?" + q);
      if (!res.ok) throw new HttpError(502, "E_UPSTREAM", "the platform app did not answer the audit query", { status: res.status });
      return c.json(await res.json());
    }
    if (source !== "host") throw invalid("source is host, platform or business");
    const where = ["tenant_id = ?"];
    const args: (string | number)[] = [t.id];
    const add = (sql: string, v: string | number | undefined) => v !== undefined && v !== "" && (where.push(sql), args.push(v));
    add("action = ?", c.req.query("action"));
    add("actor_id = ?", c.req.query("actor"));
    add("app_id = ?", c.req.query("app"));
    add("at >= ?", timeOf(c.req.query("from")));
    add("at < ?", timeOf(c.req.query("to")));
    if (cursor) add("id < ?", Number(cursor));
    const rows = await all<AuditRow>(c.env.DB, `SELECT * FROM audit WHERE ${where.join(" AND ")} ORDER BY id DESC LIMIT ?`, ...args, limit + 1);
    const page = rows.slice(0, limit);
    return c.json({
      items: page.map((r) => ({
        id: String(r.id),
        at: iso(r.at),
        source: "host" as const,
        action: r.action,
        actor: { type: r.actor_type, ...(r.actor_id ? { id: r.actor_id } : {}), ...(r.actor_name ? { name: r.actor_name } : {}) },
        ...(r.app_id ? { appId: r.app_id } : {}),
        ...(r.target ? { target: json(r.target, {}) } : {}),
        ...(r.data ? { data: json(r.data, {}) } : {}),
        ...(r.ip ? { ip: r.ip } : {}),
      })),
      ...(rows.length > limit ? { cursor: String(page[page.length - 1]!.id) } : {}),
    });
  });
