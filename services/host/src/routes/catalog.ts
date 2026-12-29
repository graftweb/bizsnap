import { Hono } from "hono";
import type { BizSnapManifest } from "@bizsnap/manifest";
import { catalogFor, graftFile, usesApp } from "../catalog.js";
import type { AppEnv } from "../context.js";
import { first, json, reads, stmt } from "../db.js";
import { notFound } from "../errors.js";
import { authed } from "../middleware.js";
import { fileKey, isPublicFile } from "../packages/files.js";

export const catalogRoutes = new Hono<AppEnv>()
  .use("*", authed)
  .get("/", async (c) => c.json(await catalogFor(c.env.DB, c.get("tenant").id, c.get("permissions"))))
  .get("/apps/:app/:file", async (c) => {
    const t = c.get("tenant");
    const appId = c.req.param("app");
    const db = c.env.DB;
    const [rows, apps] = await reads(db, [
      stmt(db, "SELECT r2_key, version, content_hash FROM catalog_apps WHERE tenant_id = ? AND app_id = ?", t.id, appId),
      stmt(db, "SELECT has_back_end FROM apps WHERE tenant_id = ? AND app_id = ?", t.id, appId),
    ]);
    const row = rows![0] as { r2_key: string; version: string; content_hash: string } | undefined;
    const app = apps![0] as { has_back_end: number } | undefined;
    if (!row || c.req.param("file") !== graftFile(row.version, row.content_hash) || !usesApp(c.get("permissions"), appId, app?.has_back_end === 1)) throw notFound("no such app");
    const o = await c.env.PACKAGES.get(row.r2_key);
    if (!o) throw notFound("no such app");
    return new Response(o.body, { headers: { "content-type": "application/vnd.graft.package+zip", "cache-control": "private, max-age=31536000, immutable" } });
  })
  .get("/packages/:id/:version/files/*", async (c) => {
    const t = c.get("tenant");
    const id = c.req.param("id");
    const version = c.req.param("version");
    const prefix = `/api/catalog/packages/${encodeURIComponent(id)}/${encodeURIComponent(version)}/files/`;
    const path = decodeURIComponent(new URL(c.req.url).pathname.slice(prefix.length));
    const v = await first<{ manifest: string }>(c.env.DB, "SELECT manifest FROM package_versions WHERE tenant_id = ? AND package_id = ? AND version = ?", t.id, id, version);
    if (!v) throw notFound("no such file");
    const m = json<BizSnapManifest>(v.manifest, {} as BizSnapManifest);
    const schemas = (m.widgets ?? []).flatMap((w) => (w.config ? [w.config.schema] : []));
    if (!(isPublicFile(path, schemas) || path === m.icon || (m.shortcuts ?? []).some((s) => s.icon === path))) throw notFound("no such file");
    const o = await c.env.PACKAGES.get(fileKey(t.id, id, version, path));
    if (!o) throw notFound("no such file");
    const type = path.endsWith(".svg") ? "image/svg+xml" : path.endsWith(".png") ? "image/png" : path.endsWith(".json") ? "application/json" : path.endsWith(".webp") ? "image/webp" : "application/octet-stream";
    return new Response(o.body, { headers: { "content-type": type, "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" } });
  });
