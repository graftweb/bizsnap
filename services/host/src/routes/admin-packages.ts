import { Hono } from "hono";
import { MAX_PACKAGE_BYTES, type Localized } from "@bizsnap/manifest";
import { audit } from "../audit.js";
import type { AppEnv, Ctx } from "../context.js";
import { all, first, json, stmt } from "../db.js";
import { conflict, HttpError, invalid, notFound } from "../errors.js";
import { admin, authed, jsonBody } from "../middleware.js";
import { iso, type TenantRow } from "../model.js";
import { createJob, getJob, jobOut, startJob, type JobRow } from "../packages/jobs.js";
import { delegateRequests, plan as makePlan, qualified, type InstallPlan } from "../packages/plan.js";
import { compareVersions } from "../packages/semver.js";
import { getInstall, installedPackages, loadVersion, storePackage, type Loaded } from "../packages/store.js";
import { adminClient, call } from "../rootstock.js";
import { publish } from "../hub/publish.js";
import { object, strList } from "../validate.js";

/** The plan for installing a version now, with the tenant's current state. */
export async function planFor(c: Ctx, t: TenantRow, id: string, version: string): Promise<{ plan: InstallPlan; target: Loaded; previous?: Loaded }> {
  const target = await loadVersion(c.env, t.id, id, version);
  const inst = await getInstall(c.env.DB, t.id, id);
  const previous = inst ? await loadVersion(c.env, t.id, id, inst.version) : undefined;
  const admin = await adminClient(c.env, t);
  const secretsSet: Record<string, string[]> = {};
  for (const a of target.check.apps) {
    if (!a.rootstock) continue;
    secretsSet[a.id] = await admin.listSecrets(a.id).then((p) => p.items.filter((s) => s.set).map((s) => s.name), () => []);
  }
  const plan = makePlan({ manifest: target.manifest, apps: target.check.apps, issues: target.check.issues, installed: await installedPackages(c.env.DB, t.id), ...(previous ? { previous: { version: previous.manifest.version, apps: previous.check.apps } } : {}), secretsSet });
  if (inst) {
    // The decisions in effect, so that an upgrade can keep them: the approvals of the job that put the installed
    // version in place, and the trust of now (which the package page also changes).
    const last = await first<{ input: string }>(c.env.DB, "SELECT input FROM jobs WHERE tenant_id = ? AND package_id = ? AND version = ? AND kind != 'uninstall' AND status = 'succeeded' ORDER BY started_at DESC LIMIT 1", t.id, id, inst.version);
    const approved = new Set(json<{ approve?: string[] }>(last?.input, {}).approve ?? []);
    const trusted = new Set((await all<{ app_id: string; permission: string }>(c.env.DB, "SELECT app_id, permission FROM pretrusted WHERE tenant_id = ?", t.id)).map(qualified2));
    for (const p of plan.needsApproval) if (approved.has(qualified(p))) p.approved = true;
    for (const d of plan.delegated) if (trusted.has(qualified(d))) d.preTrusted = true;
  }
  return { plan, target, ...(previous ? { previous } : {}) };
}

function qualifiedList(b: Record<string, unknown>, key: string, allowed: Set<string>): string[] {
  const list = strList(b, key, { optional: true, max: 500 }) ?? [];
  const bad = list.filter((x) => !allowed.has(x));
  if (bad.length) throw invalid(`${key}: not in the plan: ${bad.join(", ")}`, bad.map((x) => ({ path: key, message: x })));
  return list;
}

async function summary(c: Ctx, t: TenantRow, id: string) {
  const p = await first<{ id: string; name: string; icon: string | null }>(c.env.DB, "SELECT id, name, icon FROM packages WHERE tenant_id = ? AND id = ?", t.id, id);
  if (!p) return undefined;
  const versions = (await all<{ version: string }>(c.env.DB, "SELECT version FROM package_versions WHERE tenant_id = ? AND package_id = ?", t.id, id)).map((v) => v.version).sort((a, b) => compareVersions(b, a));
  const inst = await getInstall(c.env.DB, t.id, id);
  const iconVersion = inst?.version ?? versions[0];
  return {
    id: p.id,
    name: json<Localized>(p.name, p.name),
    ...(p.icon && iconVersion ? { iconUrl: `/api/catalog/packages/${encodeURIComponent(id)}/${encodeURIComponent(iconVersion)}/files/${p.icon}` } : {}),
    ...(inst ? { installed: { version: inst.version, installedAt: iso(inst.installed_at), status: inst.status } } : {}),
    versions,
  };
}

export const adminPackageRoutes = new Hono<AppEnv>()
  .use("*", authed, admin)
  .get("/", async (c) => {
    const t = c.get("tenant");
    const ids = await all<{ id: string }>(c.env.DB, "SELECT id FROM packages WHERE tenant_id = ? ORDER BY id", t.id);
    const items = [];
    for (const { id } of ids) items.push(await summary(c, t, id));
    return c.json({ items });
  })
  .post("/", async (c) => {
    const t = c.get("tenant");
    const size = Number(c.req.header("content-length") ?? "0");
    if (size > MAX_PACKAGE_BYTES) throw new HttpError(413, "E_INVALID", "the package is larger than 50 MB");
    const zip = new Uint8Array(await c.req.arrayBuffer());
    if (zip.byteLength === 0 || zip.byteLength > MAX_PACKAGE_BYTES) throw new HttpError(413, "E_INVALID", "send the .bizsnap file as the body (at most 50 MB)");
    const { row, check } = await storePackage(c.env, t.id, zip, c.get("user").id);
    const { plan } = await planFor(c, t, row.package_id, row.version);
    await audit(c, t.id, { action: "package.upload", target: { type: "package", id: row.package_id, label: row.version }, data: { digest: row.digest, size: row.size } });
    return c.json({ id: row.package_id, version: row.version, issues: check.issues, plan }, 201);
  })
  .get("/:id", async (c) => {
    const t = c.get("tenant");
    const s = await summary(c, t, c.req.param("id"));
    if (!s) throw notFound("no such package");
    const version = s.installed?.version ?? s.versions[0]!;
    const v = await first<{ manifest: string }>(c.env.DB, "SELECT manifest FROM package_versions WHERE tenant_id = ? AND package_id = ? AND version = ?", t.id, s.id, version);
    return c.json({ ...s, manifest: json(v?.manifest, {}) });
  })
  .get("/:id/plan", async (c) => {
    const t = c.get("tenant");
    const version = c.req.query("version");
    if (!version) throw invalid("version is required");
    return c.json((await planFor(c, t, c.req.param("id"), version)).plan);
  })
  .post("/:id/install", async (c) => {
    const t = c.get("tenant");
    const id = c.req.param("id");
    const b = object(await jsonBody(c));
    const version = typeof b.version === "string" ? b.version : "";
    if (!version) throw invalid("version is required");
    const inst = await getInstall(c.env.DB, t.id, id);
    if (inst && inst.status !== "installed" && inst.status !== "failed") throw conflict(`${id} is ${inst.status}`);
    if (inst && compareVersions(version, inst.version) < 0) throw invalid(`${version} is older than the installed ${inst.version}; use rollback`);
    const { plan, target, previous } = await planFor(c, t, id, version);
    if (plan.blocking.length) throw new HttpError(409, "E_CONFLICT", "the package cannot be installed", { blocking: plan.blocking });
    const approve = qualifiedList(b, "approve", new Set(plan.needsApproval.map(qualified)));
    const approved = new Set(approve);
    const preTrusted = qualifiedList(b, "preTrusted", new Set(plan.delegated.filter((d) => d.preTrustable || approved.has(qualified(d))).map(qualified)));
    const createRoles = strList(b, "createRoles", { optional: true, max: 100 }) ?? [];
    const unknownRoles = createRoles.filter((r) => !plan.roles.some((x) => x.id === r));
    if (unknownRoles.length) throw invalid("createRoles: not suggested by the package: " + unknownRoles.join(", "));

    const quotas: Record<string, Record<string, number>> = {};
    if (b.quotas !== undefined) {
      for (const [appId, byBinding] of Object.entries(object(b.quotas))) {
        for (const [binding, q] of Object.entries(object(byBinding))) {
          if (!plan.resources.some((r) => r.appId === appId && r.binding === binding)) throw invalid(`quotas: ${appId} has no resource ${binding}`);
          if (typeof q !== "number" || !Number.isInteger(q) || q <= 0) throw invalid(`quotas.${appId}.${binding} must be a positive number of bytes`);
          (quotas[appId] ??= {})[binding] = q;
        }
      }
    }
    // Secrets go to Rootstock now and are never stored here.
    const given: Record<string, Record<string, string>> = {};
    if (b.secrets !== undefined) {
      for (const [appId, byName] of Object.entries(object(b.secrets))) {
        for (const [name, value] of Object.entries(object(byName))) {
          if (!plan.secrets.some((s) => s.appId === appId && s.name === name)) throw invalid(`secrets: ${appId} declares no secret ${name}`);
          if (typeof value !== "string" || value.length === 0 || value.length > 65536) throw invalid(`secrets.${appId}.${name} must be a string of at most 65536 characters`);
          (given[appId] ??= {})[name] = value;
        }
      }
    }
    const missing = plan.secrets.filter((s) => s.required && !s.set && given[s.appId]?.[s.name] === undefined);
    if (missing.length) throw new HttpError(422, "E_INVALID", "required secrets are missing", { secrets: missing.map((s) => `${s.appId} ${s.name}`) });
    const rs = await adminClient(c.env, t);
    for (const [appId, byName] of Object.entries(given)) for (const [name, value] of Object.entries(byName)) await call(rs.putSecret(appId, name, value));

    const job = await createJob(c.env, t, {
      packageId: id,
      version,
      ...(inst ? { fromVersion: inst.version } : {}),
      kind: inst ? "upgrade" : "install",
      input: { approve, preTrusted, quotas, createRoles },
      target: target.check.apps,
      current: previous?.check.apps ?? [],
      startedBy: c.get("user").id,
    });
    await audit(c, t.id, { action: inst ? "package.upgrade.start" : "package.install.start", target: { type: "package", id, label: version }, data: { job: job.id, approve, preTrusted, secrets: Object.entries(given).flatMap(([a, s]) => Object.keys(s).map((n) => `${a} ${n}`)) } });
    await startJob(c.env, c.executionCtx, t.id, job.id);
    return c.json(jobOut((await getJob(c.env.DB, t.id, job.id)) ?? job), 202);
  })
  .post("/:id/rollback", async (c) => {
    const t = c.get("tenant");
    const id = c.req.param("id");
    const b = object(await jsonBody(c));
    const version = typeof b.version === "string" ? b.version : "";
    const inst = await getInstall(c.env.DB, t.id, id);
    if (!inst || inst.status !== "installed") throw conflict(`${id} is not installed`);
    if (!version || compareVersions(version, inst.version) >= 0) throw invalid("version must be older than the installed one");
    const target = await loadVersion(c.env, t.id, id, version);
    const current = await loadVersion(c.env, t.id, id, inst.version);
    for (const a of target.check.apps.filter((x) => x.rootstock)) {
      if (!(await first(c.env.DB, "SELECT 1 FROM app_deployments WHERE tenant_id = ? AND app_id = ? AND package_version = ?", t.id, a.id, version))) throw conflict(`${version} was never installed here, so ${a.id} has no deployment to go back to`);
    }
    const last = await first<{ input: string }>(c.env.DB, "SELECT input FROM jobs WHERE tenant_id = ? AND package_id = ? AND version = ? AND status = 'succeeded' ORDER BY started_at DESC LIMIT 1", t.id, id, version);
    const before = json<{ approve?: string[]; quotas?: Record<string, Record<string, number>> }>(last?.input, {});
    // The trust is kept as it is now: the package page changes it outside jobs.
    // Only what that version asks for.
    const asked = new Set(target.check.apps.flatMap((a) => delegateRequests(a).map((p) => `${a.id} ${p}`)));
    const trusted = (await all<{ app_id: string; permission: string }>(c.env.DB, "SELECT app_id, permission FROM pretrusted WHERE tenant_id = ?", t.id)).map((r) => `${r.app_id} ${r.permission}`).filter((k) => asked.has(k));
    const job = await createJob(c.env, t, {
      packageId: id,
      version,
      fromVersion: inst.version,
      kind: "rollback",
      input: { approve: before.approve ?? [], preTrusted: trusted, quotas: before.quotas ?? {}, createRoles: [] },
      target: target.check.apps,
      current: current.check.apps,
      startedBy: c.get("user").id,
    });
    await audit(c, t.id, { action: "package.rollback.start", target: { type: "package", id, label: version }, data: { job: job.id, from: inst.version } });
    await startJob(c.env, c.executionCtx, t.id, job.id);
    return c.json(jobOut((await getJob(c.env.DB, t.id, job.id)) ?? job), 202);
  })
  .delete("/:id", async (c) => {
    const t = c.get("tenant");
    const id = c.req.param("id");
    const inst = await getInstall(c.env.DB, t.id, id);
    if (!inst || (inst.status !== "installed" && inst.status !== "failed")) throw conflict(`${id} is not installed`);
    const current = await loadVersion(c.env, t.id, id, inst.version);
    const purge = c.req.query("purge") === "true";
    const job = await createJob(c.env, t, { packageId: id, version: inst.version, fromVersion: inst.version, kind: "uninstall", input: { approve: [], preTrusted: [], quotas: {}, createRoles: [], purge }, target: current.check.apps, current: current.check.apps, startedBy: c.get("user").id });
    await audit(c, t.id, { action: "package.uninstall.start", target: { type: "package", id, label: inst.version }, data: { job: job.id, purge } });
    await startJob(c.env, c.executionCtx, t.id, job.id);
    return c.json(jobOut((await getJob(c.env.DB, t.id, job.id)) ?? job), 202);
  })
  .get("/:id/delegated", async (c) => {
    const t = c.get("tenant");
    const apps = await all<{ app_id: string; delegate: string }>(c.env.DB, "SELECT app_id, delegate FROM apps WHERE tenant_id = ? AND package_id = ? ORDER BY app_id", t.id, c.req.param("id"));
    const trusted = new Set((await all<{ app_id: string; permission: string }>(c.env.DB, `SELECT app_id, permission FROM pretrusted WHERE tenant_id = ?`, t.id)).map(qualified2));
    return c.json({ items: apps.flatMap((a) => json<string[]>(a.delegate, []).map((permission) => ({ appId: a.app_id, permission, preTrusted: trusted.has(`${a.app_id} ${permission}`) }))) });
  })
  .put("/:id/delegated", async (c) => {
    const t = c.get("tenant");
    const id = c.req.param("id");
    const apps = await all<{ app_id: string; delegate: string }>(c.env.DB, "SELECT app_id, delegate FROM apps WHERE tenant_id = ? AND package_id = ?", t.id, id);
    if (apps.length === 0) throw notFound(`${id} is not installed`);
    const allowed = new Set(apps.flatMap((a) => json<string[]>(a.delegate, []).map((p) => `${a.app_id} ${p}`)));
    const list = qualifiedList(object(await jsonBody(c)), "preTrusted", allowed);
    await c.env.DB.batch([
      ...apps.map((a) => stmt(c.env.DB, "DELETE FROM pretrusted WHERE tenant_id = ? AND app_id = ?", t.id, a.app_id)),
      ...list.map((q) => {
        const [appId, permission] = q.split(" ") as [string, string];
        return stmt(c.env.DB, "INSERT INTO pretrusted (tenant_id, app_id, permission) VALUES (?, ?, ?)", t.id, appId, permission);
      }),
    ]);
    await audit(c, t.id, { action: "package.delegated", target: { type: "package", id }, data: { preTrusted: list } });
    await publish(c.env, t.id, ...apps.map((a) => ({ to: { all: true as const }, event: "permissions.changed", data: { app: a.app_id, granted: [], revoked: [] } })));
    return c.body(null, 204);
  });

const qualified2 = (r: { app_id: string; permission: string }) => `${r.app_id} ${r.permission}`;

export const adminJobRoutes = new Hono<AppEnv>()
  .use("*", authed, admin)
  .get("/", async (c) => {
    const t = c.get("tenant");
    const pkg = c.req.query("package");
    const limit = Math.min(200, Math.max(1, Number(c.req.query("limit")) || 50));
    const cursor = Number(c.req.query("cursor")) || Number.MAX_SAFE_INTEGER;
    const rows = pkg
      ? await all<JobRow>(c.env.DB, "SELECT * FROM jobs WHERE tenant_id = ? AND package_id = ? AND started_at < ? ORDER BY started_at DESC LIMIT ?", t.id, pkg, cursor, limit + 1)
      : await all<JobRow>(c.env.DB, "SELECT * FROM jobs WHERE tenant_id = ? AND started_at < ? ORDER BY started_at DESC LIMIT ?", t.id, cursor, limit + 1);
    const page = rows.slice(0, limit);
    return c.json({ items: page.map(jobOut), ...(rows.length > limit ? { cursor: String(page[page.length - 1]!.started_at) } : {}) });
  })
  .get("/:id", async (c) => {
    const j = await getJob(c.env.DB, c.get("tenant").id, c.req.param("id"));
    if (!j) throw notFound("no such job");
    return c.json(jobOut(j));
  });
