import { Hono } from "hono";
import { APP_ID_PATTERN } from "@bizsnap/manifest";
import { audit } from "../audit.js";
import type { AppEnv } from "../context.js";
import { invalid, notFound } from "../errors.js";
import { admin, authed, jsonBody } from "../middleware.js";
import { getApp } from "../model.js";
import { adminClient, call } from "../rootstock.js";
import { object, str } from "../validate.js";

const SECRET_NAME = /^[A-Z_][A-Z0-9_]{0,63}$/;

/** Rootstock's view of an installed app, for the diagnostics pages; and its secrets. */
export const adminAppRoutes = new Hono<AppEnv>()
  .use("*", authed, admin)
  .use("/:app/*", async (c, next) => {
    const appId = c.req.param("app") ?? "";
    if (!APP_ID_PATTERN.test(appId) || !(await getApp(c.env.DB, c.get("tenant").id, appId))) throw notFound("no such app");
    await next();
  })
  .put("/:app/secrets/:name", async (c) => {
    const appId = c.req.param("app");
    const name = c.req.param("name");
    if (!SECRET_NAME.test(name)) throw invalid("not a secret name");
    const value = str(object(await jsonBody(c)), "value", { min: 1, max: 65536 });
    await call((await adminClient(c.env, c.get("tenant"))).putSecret(appId, name, value));
    await audit(c, c.get("tenant").id, { action: "app.secret.put", appId, target: { type: "secret", id: name } });
    return c.body(null, 204);
  })
  .get("/:app/logs", async (c) => {
    const q = c.req.query();
    const limit = q.limit ? Number(q.limit) : undefined;
    return c.json(await call((await adminClient(c.env, c.get("tenant"))).listLogs(c.req.param("app"), { ...(limit ? { limit } : {}), ...(q.after ? { after: q.after } : {}), ...(q.before ? { before: q.before } : {}), ...(q.type ? { type: q.type as never } : {}), ...(q.requestId ? { requestId: q.requestId } : {}) })));
  })
  .get("/:app/metrics", async (c) => {
    const q = c.req.query();
    return c.json(await call((await adminClient(c.env, c.get("tenant"))).getMetrics(c.req.param("app"), { ...(q.from ? { from: Number(q.from) } : {}), ...(q.to ? { to: Number(q.to) } : {}), ...(q.step ? { step: q.step } : {}) } as never)));
  })
  .get("/:app/deployments", async (c) => c.json(await call((await adminClient(c.env, c.get("tenant"))).listDeployments(c.req.param("app"), { limit: 50 }))))
  .get("/:app/usage", async (c) => c.json(await call((await adminClient(c.env, c.get("tenant"))).getUsage(c.req.param("app")))));
