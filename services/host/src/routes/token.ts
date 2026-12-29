import { Hono } from "hono";
import { APP_ID_PATTERN } from "@bizsnap/manifest";
import type { BizSnapClaims } from "../claims.js";
import type { AppEnv } from "../context.js";
import { delegationState } from "../delegation.js";
import { forbidden, notFound } from "../errors.js";
import { authed, jsonBody } from "../middleware.js";
import { getApp, packageApps, tenantSettings, userOrgUnits, userRoles } from "../model.js";
import { ceiling } from "../rbac.js";
import { call, gatewayOf, tokenClient } from "../rootstock.js";
import { object, optStr, str } from "../validate.js";

export const tokenRoutes = new Hono<AppEnv>().use("*", authed).post("/", async (c) => {
  const b = object(await jsonBody(c));
  const target = str(b, "target", { pattern: APP_ID_PATTERN, max: 128 });
  const azp = optStr(b, "azp", { pattern: APP_ID_PATTERN, max: 128 });
  const narrow = optStr(b, "narrow", { max: 4000 });
  const t = c.get("tenant");
  const u = c.get("user");
  const targetApp = await getApp(c.env.DB, t.id, target);
  if (!targetApp || targetApp.has_back_end !== 1) throw notFound(`${target} has no backend installed`);
  const actorApp = azp === undefined || azp === target ? targetApp : await getApp(c.env.DB, t.id, azp);
  if (!actorApp) throw notFound(`${azp} is not installed`);
  const delegation = await delegationState(c.env.DB, t.id, u.id, actorApp);
  const scope = ceiling({ rbac: c.get("permissions"), target, ...(azp !== undefined ? { azp } : {}), delegation, packageApps: await packageApps(c.env.DB, t.id, actorApp.app_id) });
  if (scope.length === 0) throw forbidden(`the user may not use ${target}`, { target });
  const s = tenantSettings(t);
  const units = await userOrgUnits(c.env.DB, t.id, u.id);
  const claims: BizSnapClaims = { name: u.name, roles: await userRoles(c.env.DB, t.id, u.id), locale: u.locale ?? s.defaultLocale, tz: u.time_zone ?? s.defaultTimeZone, ...(units.length ? { orgUnits: units } : {}) };
  const tokens = await tokenClient(c.env, t);
  const r = await call(
    tokens.exchange({
      app: target,
      userId: u.id,
      scope: scope.join(" "),
      via: azp !== undefined ? "graft" : "direct",
      ...(azp !== undefined ? { azp } : {}),
      ...(narrow !== undefined ? { narrow } : {}),
      claims: claims as unknown as Record<string, unknown>,
    }),
  );
  return c.json({ access_token: r.access_token, expires_in: Math.max(0, Math.floor((r.expiresAt - Date.now()) / 1000)), scope: r.scope, gateway: gatewayOf(c.env, t.id) });
});
