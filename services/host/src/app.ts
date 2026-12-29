import { Hono } from "hono";
import type { AppEnv } from "./context.js";
import { isTransient } from "./db.js";
import { errorResponse, HttpError, notFound } from "./errors.js";
import { csrf, tenant } from "./middleware.js";
import { assertTenantMode } from "./tenant.js";
import { adminAppRoutes } from "./routes/admin-apps.js";
import { adminMiscRoutes } from "./routes/admin-misc.js";
import { adminJobRoutes, adminPackageRoutes } from "./routes/admin-packages.js";
import { catalogRoutes } from "./routes/catalog.js";
import { eventRoutes } from "./routes/events.js";
import { hostApiRoutes } from "./routes/host-api.js";
import { adminOrgRoutes } from "./routes/admin-org.js";
import type { PlatformPackage } from "./platform.js";
import { adminRoleRoutes } from "./routes/admin-roles.js";
import { adminUserRoutes } from "./routes/admin-users.js";
import { authRoutes } from "./routes/auth.js";
import { meRoutes } from "./routes/me.js";
import { operatorRoutes } from "./routes/operator.js";
import { permissionRoutes } from "./routes/permissions.js";
import { tokenRoutes } from "./routes/token.js";

export interface AppOptions {
  /** The platform app's .rootstock, deployed to every new tenant. */
  platformPackage?: PlatformPackage;
}

/** The host backend's HTTP API (/api), and the host API for apps (/host/v1). */
export function createApp(options: AppOptions = {}) {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    const started = Date.now();
    c.set("requestId", crypto.randomUUID());
    assertTenantMode(c.env, c.req.raw);
    await next();
    c.header("cache-control", c.res.headers.get("cache-control") ?? "no-store");
    // The time spent in the Worker (its I/O included), apart from the network: npm run bench reads it. Then where
    // the time of the Rootstock answers it relayed went (rs-app, rs-sql, rs-gateway, …).
    c.header("server-timing", [`app;dur=${Date.now() - started}`, ...(c.get("upstreamTiming") ?? [])].join(", "));
  });
  app.onError((err, c) => {
    if (err instanceof HttpError) {
      // A failure of the host or of Rootstock (with the gateway's request id in the detail), to look up later.
      if (err.status >= 500) console.error("failed", c.get("requestId"), c.req.method, c.req.path, err.status, err.code, err.message, JSON.stringify(err.detail ?? {}));
      return errorResponse(err, c.get("requestId"));
    }
    const transient = isTransient(err);
    console.error(transient ? "d1 unavailable" : "unhandled", c.get("requestId"), err);
    if (transient) return errorResponse(new HttpError(503, "E_UNAVAILABLE", "the database is briefly unavailable, try again", undefined, { "retry-after": "1" }), c.get("requestId"));
    return errorResponse(new HttpError(500, "E_INTERNAL", "internal error"), c.get("requestId"));
  });
  app.notFound((c) => errorResponse(notFound("no such endpoint"), c.get("requestId")));

  // For load balancers and deploy checks: no tenant, no secrets, only whether D1 answers.
  app.get("/api/health", async (c) => {
    const ok = await c.env.DB.prepare("SELECT 1").first().then(() => true, () => false);
    return c.json({ ok, ...(c.env.BUILD_ID ? { build: c.env.BUILD_ID } : {}) }, ok ? 200 : 503);
  });
  app.route("/api/operator", operatorRoutes(options.platformPackage));
  app.route("/host/v1", hostApiRoutes);

  const api = new Hono<AppEnv>();
  api.use("*", tenant, csrf);
  api.route("/auth", authRoutes);
  api.route("/me", meRoutes);
  api.route("/rootstock-token", tokenRoutes);
  api.route("/permissions", permissionRoutes);
  api.route("/admin/users", adminUserRoutes);
  api.route("/admin/roles", adminRoleRoutes);
  api.route("/admin/packages", adminPackageRoutes);
  api.route("/admin/jobs", adminJobRoutes);
  api.route("/admin/apps", adminAppRoutes);
  api.route("/catalog", catalogRoutes);
  api.route("/events", eventRoutes);
  api.route("/admin/org-units", adminOrgRoutes);
  api.route("/admin", adminMiscRoutes);
  app.route("/api", api);
  return app;
}
