import { Hono } from "hono";
import { APP_ID_PATTERN } from "@bizsnap/manifest";
import { audit } from "../audit.js";
import type { AppEnv } from "../context.js";
import { json, run, stmt } from "../db.js";
import { answers, appPermissions, delegationState, syncOfflineConsent } from "../delegation.js";
import { publish } from "../hub/publish.js";
import { invalid, notFound } from "../errors.js";
import { authed, jsonBody } from "../middleware.js";
import { getApp, packageApps } from "../model.js";
import { BASE_PERMISSIONS, hasPermission, isRequested, meet } from "../rbac.js";
import { object, str, strList } from "../validate.js";

const appParam = (v: string | undefined) => {
  if (!v || !APP_ID_PATTERN.test(v)) throw invalid("app must be an app id", [{ path: "app", message: "app id" }]);
  return v;
};

export const permissionRoutes = new Hono<AppEnv>()
  .use("*", authed)
  .get("/", async (c) => {
    const appId = appParam(c.req.query("app"));
    const t = c.get("tenant");
    const app = await getApp(c.env.DB, t.id, appId);
    if (!app) throw notFound(`${appId} is not installed`);
    return c.json(await appPermissions(c.env.DB, t.id, c.get("user").id, c.get("permissions"), appId, json(app.reasons, {})));
  })
  .post("/check", async (c) => {
    const b = object(await jsonBody(c));
    const appId = appParam(str(b, "app", { max: 128 }));
    const perms = strList(b, "permissions", { max: 100 })!;
    const t = c.get("tenant");
    const u = c.get("user");
    const app = await getApp(c.env.DB, t.id, appId);
    const d = await delegationState(c.env.DB, t.id, u.id, app);
    const family = await packageApps(c.env.DB, t.id, appId);
    const out: Record<string, boolean> = {};
    for (const p of perms) out[p] = app !== undefined && hasPermission(c.get("permissions"), appId, p, d, family);
    return c.json(out);
  })
  .post("/grant", async (c) => {
    const b = object(await jsonBody(c));
    const appId = appParam(str(b, "app", { max: 128 }));
    const allow = strList(b, "allow", { max: 100 })!;
    const deny = strList(b, "deny", { optional: true, max: 100 }) ?? [];
    const remember = b.remember === true;
    const t = c.get("tenant");
    const u = c.get("user");
    const app = await getApp(c.env.DB, t.id, appId);
    if (!app) throw notFound(`${appId} is not installed`);
    const roles = [...c.get("permissions"), ...BASE_PERMISSIONS];
    const requested = json<string[]>(app.delegate, []);
    const now = Date.now();
    const accepted = allow.filter((p) => isRequested(requested, p) && meet(p, roles).length > 0);
    const writes = [
      ...accepted.map((p) =>
        stmt(c.env.DB, "INSERT INTO consents (tenant_id, user_id, app_id, permission, state, remember, at) VALUES (?, ?, ?, ?, 'allow', 0, ?) ON CONFLICT DO UPDATE SET state = 'allow', remember = 0, at = excluded.at", t.id, u.id, appId, p, now),
      ),
      ...deny
        .filter((p) => isRequested(requested, p))
        .map((p) =>
          stmt(c.env.DB, "INSERT INTO consents (tenant_id, user_id, app_id, permission, state, remember, at) VALUES (?, ?, ?, ?, 'deny', ?, ?) ON CONFLICT DO UPDATE SET state = 'deny', remember = excluded.remember, at = excluded.at", t.id, u.id, appId, p, remember ? 1 : 0, now),
        ),
    ];
    if (writes.length) await c.env.DB.batch(writes);
    const d = await delegationState(c.env.DB, t.id, u.id, app);
    const family = await packageApps(c.env.DB, t.id, appId);
    const granted = allow.filter((p) => hasPermission(c.get("permissions"), appId, p, d, family));
    const denied = [...allow.filter((p) => !granted.includes(p)), ...deny];
    if (accepted.length) await audit(c, t.id, { action: "permission.grant", appId, data: { permissions: accepted } });
    if (deny.length) await audit(c, t.id, { action: "permission.deny", appId, data: { permissions: deny, remember } });
    await syncOfflineConsent(c.env, t, u.id, appId).catch((e) => console.error("offline consent sync failed", e));
    if (accepted.length) await publish(c.env, t.id, { to: { users: [u.id] }, event: "permissions.changed", data: { app: appId, granted, revoked: [] } });
    return c.json({ granted, denied });
  })
  .delete("/:app", async (c) => {
    const appId = appParam(c.req.param("app"));
    const t = c.get("tenant");
    const u = c.get("user");
    const raw = c.req.header("content-length") && c.req.header("content-length") !== "0" ? object(await jsonBody(c)) : {};
    const perms = strList(raw, "permissions", { optional: true, max: 100 });
    const before = (await answers(c.env.DB, t.id, u.id, appId)).consented.map((x) => x.permission);
    if (perms === undefined) await run(c.env.DB, "DELETE FROM consents WHERE tenant_id = ? AND user_id = ? AND app_id = ?", t.id, u.id, appId);
    else if (perms.length) await c.env.DB.batch(perms.map((p) => stmt(c.env.DB, "DELETE FROM consents WHERE tenant_id = ? AND user_id = ? AND app_id = ? AND permission = ?", t.id, u.id, appId, p)));
    await audit(c, t.id, { action: "permission.revoke", appId, ...(perms ? { data: { permissions: perms } } : {}) });
    await syncOfflineConsent(c.env, t, u.id, appId).catch((e) => console.error("offline consent sync failed", e));
    const revoked = perms === undefined ? before : before.filter((x) => perms.includes(x));
    await publish(c.env, t.id, { to: { users: [u.id] }, event: "permissions.changed", data: { app: appId, granted: [], revoked } });
    return c.body(null, 204);
  });

