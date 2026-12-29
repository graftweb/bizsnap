import { Hono } from "hono";
import { APP_ID_PATTERN } from "@bizsnap/manifest";
import type { BizSnapClaims } from "../claims.js";
import type { AppEnv } from "../context.js";
import { reads, stmt } from "../db.js";
import { ANSWERS_SQL, answersFrom, PRETRUSTED_SQL, requestedOf, type ConsentRow } from "../delegation.js";
import { forbidden, notFound } from "../errors.js";
import { authed, jsonBody } from "../middleware.js";
import { ORG_UNITS_SQL, PACKAGE_APPS_SQL, tenantSettings, type AppRow } from "../model.js";
import { ceiling } from "../rbac.js";
import { call, gatewayOf, idempotent, tokenClient } from "../rootstock.js";
import { object, optStr, str } from "../validate.js";

export const tokenRoutes = new Hono<AppEnv>().use("*", authed).post("/", async (c) => {
  const b = object(await jsonBody(c));
  const target = str(b, "target", { pattern: APP_ID_PATTERN, max: 128 });
  const azp = optStr(b, "azp", { pattern: APP_ID_PATTERN, max: 128 });
  const narrow = optStr(b, "narrow", { max: 4000 });
  const t = c.get("tenant");
  const u = c.get("user");
  const actor = azp ?? target;
  // Everything the token needs from D1, in one round trip.
  const db = c.env.DB;
  const [targets, actors, consents, trusted, family, units] = await reads(db, [
    stmt(db, "SELECT * FROM apps WHERE tenant_id = ? AND app_id = ?", t.id, target),
    stmt(db, "SELECT * FROM apps WHERE tenant_id = ? AND app_id = ?", t.id, actor),
    stmt(db, ANSWERS_SQL, t.id, u.id, actor),
    stmt(db, PRETRUSTED_SQL, t.id, actor),
    stmt(db, PACKAGE_APPS_SQL, t.id, actor),
    stmt(db, ORG_UNITS_SQL, t.id, u.id),
  ]);
  const targetApp = targets![0] as AppRow | undefined;
  if (!targetApp || targetApp.has_back_end !== 1) throw notFound(`${target} has no backend installed`);
  const actorApp = actors![0] as AppRow | undefined;
  if (!actorApp) throw notFound(`${azp} is not installed`);
  const a = answersFrom(consents as ConsentRow[]);
  const delegation = { requested: requestedOf(actorApp), preTrusted: (trusted as { permission: string }[]).map((r) => r.permission), consented: a.consented.map((x) => x.permission), denied: a.denied };
  const scope = ceiling({ rbac: c.get("permissions"), target, ...(azp !== undefined ? { azp } : {}), delegation, packageApps: (family as { app_id: string }[]).map((r) => r.app_id) });
  if (scope.length === 0) throw forbidden(`the user may not use ${target}`, { target });
  const s = tenantSettings(t);
  const orgUnits = (units as { unit_id: string }[]).map((r) => r.unit_id);
  const claims: BizSnapClaims = { name: u.name, roles: c.get("roles"), locale: u.locale ?? s.defaultLocale, tz: u.time_zone ?? s.defaultTimeZone, ...(orgUnits.length ? { orgUnits } : {}) };
  const tokens = await tokenClient(c.env, t);
  const r = await call(
    idempotent(() =>
      tokens.exchange({
        app: target,
        userId: u.id,
        scope: scope.join(" "),
        via: azp !== undefined ? "graft" : "direct",
        ...(azp !== undefined ? { azp } : {}),
        ...(narrow !== undefined ? { narrow } : {}),
        claims: claims as unknown as Record<string, unknown>,
      }),
    ),
  );
  return c.json({ access_token: r.access_token, expires_in: Math.max(0, Math.floor((r.expiresAt - Date.now()) / 1000)), scope: r.scope, gateway: gatewayOf(c.env, t.id) });
});
