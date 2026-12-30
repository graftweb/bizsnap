import { Hono } from "hono";
import { APP_ID_PATTERN } from "@bizsnap/manifest";
import { PLATFORM_APP } from "@bizsnap/sdk";
import { generateSigningKey, RootstockApiError } from "@graftweb/rootstock-host";
import { LOCATION_HINTS, type LocationHint } from "@graftweb/rootstock-protocol";
import type { AppEnv } from "../context.js";
import { hashPassword, newId, seal } from "../crypto.js";
import { all, first, run, stmt } from "../db.js";
import { HttpError, conflict, invalid, notFound, unauthenticated } from "../errors.js";
import { jsonBody } from "../middleware.js";
import { DEFAULT_SETTINGS, getTenantRow, iso, tenantInfo, type TenantRow } from "../model.js";
import { installPlatform, platformStatus, type PlatformPackage } from "../platform.js";
import { ADMIN_PERMISSION } from "../rbac.js";
import { call, defaultLocation, describeHost, dropClients, isLocationHint, issuerOf, operatorClient, registrationOf } from "../rootstock.js";
import { publicOrigin } from "../tenant.js";
import { LOGIN, MIN_PASSWORD, object, optStr, RESERVED_TENANT_IDS, str, TENANT_ID, type Body } from "../validate.js";

function sameKey(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** A body's location hint: null for none, undefined when it is not given. */
function locationIn(b: Body): LocationHint | null | undefined {
  const v = b.location;
  if (v === undefined || v === null || isLocationHint(v)) return v;
  throw invalid(`location must be one of ${LOCATION_HINTS.join(", ")}, or null`, [{ path: "location", message: "location hint" }]);
}

/** What changing a tenant's location does, in the answers that show it. */
const LOCATION_NOTE = "The hint applies only to data created from now on (a new app's databases, KV and blob metadata, queues and logs); existing data stays where it is.";

/** Built-in roles every tenant starts with. */
const BUILTIN_ROLES = [
  { id: "admin", name: { "zh-CN": "管理员", en: "Administrator" }, permissions: ["*"] },
  { id: "member", name: { "zh-CN": "成员", en: "Member" }, permissions: [] as string[] },
];

export const operatorRoutes = (platformPackage?: PlatformPackage) => new Hono<AppEnv>()
  .use("*", async (c, next) => {
    const m = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "");
    if (!c.env.OPERATOR_KEY || !m || !sameKey(m[1]!, c.env.OPERATOR_KEY)) throw unauthenticated("the operator key is required");
    await next();
  })
  // What a deployment needs to work: D1, R2, and Rootstock with its operator key. 503 when something fails.
  .get("/health", async (c) => {
    const check = (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => (e as Error)?.message ?? String(e));
    const [db, packages, rootstock] = await Promise.all([
      check(c.env.DB.prepare("SELECT 1 FROM tenants LIMIT 1").all()),
      check(c.env.PACKAGES.head("health")),
      // A tenant that does not exist: E_NOT_FOUND shows the gateway is there and takes the operator key.
      check(
        Promise.resolve()
          .then(() => operatorClient(c.env).getTenant("bizsnap-health-probe"))
          .catch((e) => {
            if (!(e instanceof RootstockApiError && e.code === "E_NOT_FOUND")) throw e;
          }),
      ),
    ]);
    const via = c.env.ROOTSTOCK ? "binding" : "url";
    // Cloudflare refuses a Worker's fetch of another Worker's workers.dev address in the same account (1042, as a 404).
    const hint = via === "url" && rootstock !== "ok" && new URL(c.env.ROOTSTOCK_URL).hostname.endsWith(".workers.dev") ? " (same account? use the ROOTSTOCK service binding)" : "";
    const checks = { db, packages, rootstock: rootstock + hint };
    const ok = db === "ok" && packages === "ok" && rootstock === "ok";
    return c.json({ ok, checks, rootstockVia: via }, ok ? 200 : 503);
  })
  .post("/tenants", async (c) => {
    const b = object(await jsonBody(c));
    const id = str(b, "id", { min: 1, max: 63, pattern: TENANT_ID });
    if (RESERVED_TENANT_IDS.has(id)) throw new HttpError(400, "E_INVALID", `"${id}" is reserved and cannot be a tenant id`, { issues: [{ path: "id", message: "reserved" }] });
    const name = str(b, "name", { min: 1, max: 100 });
    const a = object(b.admin);
    const login = str(a, "login", { min: 1, max: 128, pattern: LOGIN }).toLowerCase();
    const adminName = str(a, "name", { min: 1, max: 100 });
    const email = optStr(a, "email", { max: 254 });
    const password = str(a, "password", { min: MIN_PASSWORD, max: 1024 });
    if (a.mustChangePassword !== undefined && typeof a.mustChangePassword !== "boolean") throw new HttpError(400, "E_INVALID", "admin.mustChangePassword must be a boolean");
    // The operator's initial password is like one an administrator sets for a new user: changed at first sign-in.
    const mustChange = a.mustChangePassword === false ? 0 : 1;
    if (b.adopt !== undefined && typeof b.adopt !== "boolean") throw new HttpError(400, "E_INVALID", "adopt must be a boolean");
    const adopt = b.adopt === true;
    const requested = locationIn(b);
    if (await first(c.env.DB, "SELECT 1 FROM tenants WHERE id = ?", id)) throw conflict("the tenant exists");
    // A Rootstock tenant of that name may belong to another host (a preview on the same gateway): registering
    // would take over its apps and data. Only when the operator says so.
    const operator = operatorClient(c.env);
    const existing = await operator.getTenant(id).catch((e) => {
      if (e instanceof RootstockApiError && e.code === "E_NOT_FOUND") return undefined;
      throw new HttpError(502, "E_UPSTREAM", "Rootstock: " + (e as Error).message);
    });
    if (existing && !adopt) throw new HttpError(409, "E_CONFLICT", `Rootstock already has a tenant "${id}" (issuer ${existing.issuer}); pass adopt: true to take it over with its apps and data`, { rootstock: { issuer: existing.issuer, ...(existing.hostUrl ? { hostUrl: existing.hostUrl } : {}) } });

    // An adopted tenant keeps the hint it has unless the request gives one: its data is there already.
    const location = requested !== undefined ? requested : existing ? (existing.location?.hint ?? null) : defaultLocation(c.env);

    const { publicJwk, privateJwk } = await generateSigningKey("EdDSA");
    const sealed = await seal(c.env.KEY_ENCRYPTION_KEY, id, JSON.stringify(privateJwk));
    const now = Date.now();
    const row: TenantRow = { id, name, logo_url: null, brand_color: null, settings: JSON.stringify(DEFAULT_SETTINGS), signing_key: sealed, catalog_revision: 0, created_at: now };
    dropClients(id);
    await call(
      operator.putTenant(id, {
        issuer: issuerOf(c.env, id),
        jwks: { keys: [publicJwk] },
        hostUrl: publicOrigin(c.env, id) + "/host/v1",
        policy: { accessTokenTtlSeconds: DEFAULT_SETTINGS.tokenTtlSeconds, allowAnonymousClients: false },
        ...(location ? { location: { hint: location } } : {}),
      }),
    );
    try {
      await call(describeHost(c.env, row));
      const userId = newId();
      await c.env.DB.batch([
        stmt(c.env.DB, "INSERT INTO tenants (id, name, settings, signing_key, created_at) VALUES (?, ?, ?, ?, ?)", id, name, row.settings, sealed, now),
        ...BUILTIN_ROLES.map((r) => stmt(c.env.DB, "INSERT INTO roles (tenant_id, id, name, permissions, builtin) VALUES (?, ?, ?, ?, 1)", id, r.id, JSON.stringify(r.name), JSON.stringify(r.permissions))),
        stmt(c.env.DB, "INSERT INTO users (tenant_id, id, login, name, email, must_change_password, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", id, userId, login, adminName, email ?? null, mustChange, await hashPassword(password), now),
        stmt(c.env.DB, "INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES (?, ?, 'admin')", id, userId),
        stmt(c.env.DB, "INSERT INTO audit (tenant_id, at, action, actor_type, target, data) VALUES (?, ?, 'tenant.create', 'operator', ?, ?)", id, now, JSON.stringify({ type: "user", id: userId, label: adminName }), JSON.stringify({ admin: login, adminPermission: ADMIN_PERMISSION, ...(existing ? { adoptedFrom: existing.issuer } : {}) })),
      ]);
    } catch (e) {
      // An adopted tenant keeps its apps and data; it stays registered to this host.
      if (!existing) await operator.deleteTenant(id).catch(() => {});
      dropClients(id);
      throw e;
    }
    // The platform app last: when it fails the tenant still works, and POST …/platform deploys it again.
    let platform: Record<string, unknown> | undefined;
    if (platformPackage) {
      platform = await installPlatform(c.env, row, await platformPackage()).then(
        (p) => ({ installed: true, ...p }),
        (e) => ({ installed: false, error: (e as Error).message }),
      );
    }
    return c.json({ ...tenantInfo(row), location, ...(platform ? { platform } : {}) }, 201);
  })
  .get("/tenants/:id/location", async (c) => {
    const t = await getTenantRow(c.env.DB, c.req.param("id"));
    if (!t) throw notFound("no such tenant");
    const r = await call(operatorClient(c.env).getTenant(t.id));
    return c.json({ location: r.location?.hint ?? null });
  })
  // Where the tenant's data runs now (a diagnosis: nothing moves). ?app= (repeatable) names apps with a backend; the
  // platform app by default.
  .get("/tenants/:id/placement", async (c) => {
    const t = await getTenantRow(c.env.DB, c.req.param("id"));
    if (!t) throw notFound("no such tenant");
    const apps = c.req.queries("app") ?? [PLATFORM_APP];
    if (apps.length > 20 || apps.some((a) => !APP_ID_PATTERN.test(a))) throw invalid("app must be app ids (at most 20)", [{ path: "app", message: "app id" }]);
    return c.json(await call(operatorClient(c.env).getPlacement(t.id, apps)));
  })
  .put("/tenants/:id/location", async (c) => {
    const t = await getTenantRow(c.env.DB, c.req.param("id"));
    if (!t) throw notFound("no such tenant");
    const b = object(await jsonBody(c));
    if (b.location === undefined) throw invalid("location is required (a hint, or null for none)", [{ path: "location", message: "required" }]);
    const location = locationIn(b)!;
    const operator = operatorClient(c.env);
    const before = await call(operator.getTenant(t.id));
    const previous = before.location?.hint ?? null;
    if (previous !== location) {
      await call(operator.putTenant(t.id, { ...registrationOf(before), location: location ? { hint: location } : {} }));
      await run(c.env.DB, "INSERT INTO audit (tenant_id, at, action, actor_type, data) VALUES (?, ?, 'tenant.location', 'operator', ?)", t.id, Date.now(), JSON.stringify({ from: previous, to: location }));
    }
    return c.json({ location, previous, note: LOCATION_NOTE });
  })
  .post("/tenants/:id/platform", async (c) => {
    const t = await getTenantRow(c.env.DB, c.req.param("id"));
    if (!t) throw notFound("no such tenant");
    if (!platformPackage) throw new HttpError(501, "E_UNSUPPORTED", "this build has no platform package");
    // After an upgrade of the host, the tenant also gets its scopes and API description as this build declares them.
    await call(describeHost(c.env, t));
    // The build that answered: right after a deployment a request can still reach the previous version.
    return c.json({ ...(await installPlatform(c.env, t, await platformPackage())), ...(c.env.BUILD_ID ? { build: c.env.BUILD_ID } : {}) });
  })
  .get("/tenants/:id/platform", async (c) => {
    const t = await getTenantRow(c.env.DB, c.req.param("id"));
    if (!t) throw notFound("no such tenant");
    if (!platformPackage) throw new HttpError(501, "E_UNSUPPORTED", "this build has no platform package");
    return c.json({ ...(await call(platformStatus(c.env, t, await platformPackage()))), ...(c.env.BUILD_ID ? { build: c.env.BUILD_ID } : {}) });
  })
  .get("/tenants", async (c) => {
    const limit = Math.min(200, Math.max(1, Number(c.req.query("limit")) || 50));
    const cursor = c.req.query("cursor") ?? "";
    const rows = await all<TenantRow>(c.env.DB, "SELECT * FROM tenants WHERE id > ? ORDER BY id LIMIT ?", cursor, limit + 1);
    const page = rows.slice(0, limit);
    return c.json({ items: page.map((t) => ({ ...tenantInfo(t), createdAt: iso(t.created_at) })), ...(rows.length > limit ? { cursor: page[page.length - 1]!.id } : {}) });
  })
  .delete("/tenants/:id", async (c) => {
    const id = c.req.param("id");
    if (!(await first(c.env.DB, "SELECT 1 FROM tenants WHERE id = ?", id))) throw notFound("no such tenant");
    try {
      await operatorClient(c.env).deleteTenant(id);
    } catch (e) {
      if (!(e instanceof RootstockApiError && e.code === "E_NOT_FOUND")) throw new HttpError(502, "E_UPSTREAM", "Rootstock did not delete the tenant: " + (e as Error).message);
    }
    const tables = ["jobs", "app_deployments", "catalog_apps", "installs", "package_versions", "packages", "user_org_units", "org_units", "pretrusted", "consents", "audit", "login_failures", "sessions", "user_roles", "users", "roles", "apps"];
    await c.env.DB.batch(tables.map((table) => stmt(c.env.DB, `DELETE FROM ${table} WHERE tenant_id = ?`, id)).concat(stmt(c.env.DB, "DELETE FROM tenants WHERE id = ?", id)));
    dropClients(id);
    // Its packages, front ends and files.
    let cursor: string | undefined;
    do {
      const page = await c.env.PACKAGES.list({ prefix: `t/${id}/`, limit: 1000, ...(cursor ? { cursor } : {}) });
      if (page.objects.length) await c.env.PACKAGES.delete(page.objects.map((o) => o.key));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    return c.body(null, 204);
  });

