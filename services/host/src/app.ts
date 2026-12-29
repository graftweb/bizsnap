import { Hono } from "hono";
import type { AppEnv } from "./context.js";
import { errorResponse, HttpError, notFound } from "./errors.js";
import { csrf, tenant } from "./middleware.js";
import { adminAppRoutes } from "./routes/admin-apps.js";
import { adminMiscRoutes } from "./routes/admin-misc.js";
import { adminJobRoutes, adminPackageRoutes } from "./routes/admin-packages.js";
import { catalogRoutes } from "./routes/catalog.js";
import { adminRoleRoutes } from "./routes/admin-roles.js";
import { adminUserRoutes } from "./routes/admin-users.js";
import { authRoutes } from "./routes/auth.js";
import { meRoutes } from "./routes/me.js";
import { operatorRoutes } from "./routes/operator.js";
import { permissionRoutes } from "./routes/permissions.js";
import { tokenRoutes } from "./routes/token.js";

/** The host backend's HTTP API (/api). */
export function createApp() {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("requestId", crypto.randomUUID());
    await next();
    c.header("cache-control", c.res.headers.get("cache-control") ?? "no-store");
  });
  app.onError((err, c) => {
    if (err instanceof HttpError) return errorResponse(err, c.get("requestId"));
    console.error("unhandled", c.get("requestId"), err);
    return errorResponse(new HttpError(500, "E_INTERNAL", "internal error"), c.get("requestId"));
  });
  app.notFound((c) => errorResponse(notFound("no such endpoint"), c.get("requestId")));

  app.route("/api/operator", operatorRoutes);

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
  api.route("/admin", adminMiscRoutes);
  app.route("/api", api);
  return app;
}
