import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { all, json, run } from "../db.js";
import { invalid } from "../errors.js";
import { appPermissions } from "../delegation.js";
import { authed, jsonBody } from "../middleware.js";
import { getUser, userInfo, userRoles } from "../model.js";
import { object, optStr } from "../validate.js";

const LOCALE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const meRoutes = new Hono<AppEnv>()
  .use("*", authed)
  .get("/", async (c) => {
    const t = c.get("tenant");
    const u = c.get("user");
    return c.json(userInfo(t, u, await userRoles(c.env.DB, t.id, u.id)));
  })
  .patch("/", async (c) => {
    const b = object(await jsonBody(c));
    const t = c.get("tenant");
    const u = c.get("user");
    const name = optStr(b, "name", { min: 1, max: 100 });
    const locale = optStr(b, "locale", { pattern: LOCALE, max: 35 });
    const timeZone = optStr(b, "timeZone", { max: 64 });
    if (timeZone !== undefined && !isTimeZone(timeZone)) throw invalid("timeZone is not an IANA time zone", [{ path: "timeZone", message: "unknown time zone" }]);
    let avatar: string | null | undefined;
    if (b.avatarUrl === null) avatar = null;
    else avatar = optStr(b, "avatarUrl", { max: 2000, pattern: /^(https:\/\/|\/)/ });
    await run(
      c.env.DB,
      "UPDATE users SET name = coalesce(?, name), locale = coalesce(?, locale), time_zone = coalesce(?, time_zone), avatar_url = CASE WHEN ? THEN ? ELSE avatar_url END, revision = revision + 1 WHERE tenant_id = ? AND id = ?",
      name ?? null,
      locale ?? null,
      timeZone ?? null,
      avatar !== undefined ? 1 : 0,
      avatar ?? null,
      t.id,
      u.id,
    );
    const next = (await getUser(c.env.DB, t.id, u.id))!;
    return c.json(userInfo(t, next, await userRoles(c.env.DB, t.id, u.id)));
  })
  .get("/permissions", async (c) => {
    const t = c.get("tenant");
    const u = c.get("user");
    const apps = await all<{ app_id: string; reasons: string | null }>(c.env.DB, "SELECT DISTINCT c.app_id, a.reasons FROM consents c LEFT JOIN apps a ON a.tenant_id = c.tenant_id AND a.app_id = c.app_id WHERE c.tenant_id = ? AND c.user_id = ? ORDER BY c.app_id", t.id, u.id);
    const items = [];
    for (const a of apps) items.push(await appPermissions(c.env.DB, t.id, u.id, c.get("permissions"), a.app_id, json(a.reasons, {})));
    return c.json({ items });
  });
