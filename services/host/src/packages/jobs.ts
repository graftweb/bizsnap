/*
 * Install, upgrade, rollback and uninstall jobs. A job is a list of steps stored with it; running it does the
 * steps that are not done yet, in order, so a job that stopped half way can run again. When a step fails, the
 * backends the job changed are put back as they were (compensation).
 */
import { packageDigest } from "@graftweb/rootstock-protocol";
import type { AppGrant } from "@graftweb/rootstock-protocol";
import { RootstockApiError } from "@graftweb/rootstock-host";
import { unpack, type CheckedApp } from "@bizsnap/manifest";
import type { Env } from "../env.js";
import { all, first, json, run, stmt } from "../db.js";
import { newId } from "../crypto.js";
import { conflict, HttpError } from "../errors.js";
import { getTenantRow, iso, type TenantRow } from "../model.js";
import { adminClient } from "../rootstock.js";
import { publish } from "../hub/publish.js";
import { grantFor, offlineRequested, plan as makePlan, toGrant, type InstallPlan } from "./plan.js";
import { installedPackages, loadVersion, setInstall, type Loaded, type VersionApps } from "./store.js";

export type JobKind = "install" | "upgrade" | "rollback" | "uninstall";
export type JobStatus = "running" | "succeeded" | "failed" | "compensated";

export interface Step {
  name: string;
  appId?: string;
  status: "pending" | "running" | "done" | "failed" | "skipped";
  error?: { code: string; message: string };
}

/** The decisions a job applies. Secrets are written before the job starts and never stored. */
export interface JobInput {
  approve: string[];
  preTrusted: string[];
  quotas: Record<string, Record<string, number>>;
  createRoles: string[];
  purge?: boolean;
  /** Per backend, before the job: the active deployment and the grant, to put back on failure. */
  previous: Record<string, { active: string | null; grant: AppGrant | null }>;
}

export interface JobRow {
  tenant_id: string;
  id: string;
  package_id: string;
  version: string;
  from_version: string | null;
  kind: JobKind;
  status: JobStatus;
  input: string;
  steps: string;
  started_by: string | null;
  started_at: number;
  updated_at: number;
  ended_at: number | null;
}

/** A running job that has not moved for this long is considered dead. */
const STALE_MS = 20 * 60_000;
/** How long a deployment may take to become active. */
const DEPLOY_WAIT_MS = 10 * 60_000;

export function jobOut(j: JobRow) {
  return {
    id: j.id,
    package: j.package_id,
    version: j.version,
    ...(j.from_version ? { from: j.from_version } : {}),
    kind: j.kind,
    status: j.status,
    steps: json<Step[]>(j.steps, []),
    startedAt: iso(j.started_at),
    ...(j.ended_at ? { endedAt: iso(j.ended_at) } : {}),
  };
}

export const getJob = (db: D1Database, tenantId: string, id: string) => first<JobRow>(db, "SELECT * FROM jobs WHERE tenant_id = ? AND id = ?", tenantId, id);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const backends = (apps: CheckedApp[]) => apps.filter((a) => a.rootstock).map((a) => a.id);

/** The steps of a job. */
export function stepsFor(kind: JobKind, target: CheckedApp[], current: CheckedApp[]): Step[] {
  const s = (name: string, appId?: string): Step => ({ name, ...(appId ? { appId } : {}), status: "pending" });
  const targetIds = new Set(target.map((a) => a.id));
  const removed = backends(current).filter((id) => !targetIds.has(id));
  if (kind === "uninstall") return [s("uncatalog"), ...backends(current).map((id) => s("remove", id))];
  const out: Step[] = [];
  for (const id of backends(target)) out.push(s("grant", id), s("resources", id), s(kind === "rollback" ? "rollback" : "deploy", id));
  for (const id of removed) out.push(s("remove", id));
  out.push(s("catalog"));
  return out;
}

async function previousState(env: Env, t: TenantRow, appIds: string[]): Promise<JobInput["previous"]> {
  const admin = await adminClient(env, t);
  const out: JobInput["previous"] = {};
  for (const id of appIds) {
    const active = await admin.listDeployments(id, { limit: 1 }).then((h) => h.active, () => null);
    const grant = (await admin.getGrant(id).catch(() => undefined)) ?? null;
    out[id] = { active, grant };
  }
  return out;
}

export async function createJob(
  env: Env,
  t: TenantRow,
  o: { packageId: string; version: string; fromVersion?: string; kind: JobKind; input: Omit<JobInput, "previous">; target: CheckedApp[]; current: CheckedApp[]; startedBy: string },
): Promise<JobRow> {
  const now = Date.now();
  await run(env.DB, "UPDATE jobs SET status = 'failed', ended_at = ? WHERE tenant_id = ? AND status = 'running' AND updated_at < ?", now, t.id, now - STALE_MS);
  if (await first(env.DB, "SELECT 1 FROM jobs WHERE tenant_id = ? AND status = 'running'", t.id)) throw conflict("another install job is running");
  const previous = await previousState(env, t, [...new Set([...backends(o.target), ...backends(o.current)])]);
  const id = newId();
  const input: JobInput = { ...o.input, previous };
  await run(
    env.DB,
    "INSERT INTO jobs (tenant_id, id, package_id, version, from_version, kind, status, input, steps, started_by, started_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?, ?, ?, ?)",
    t.id,
    id,
    o.packageId,
    o.version,
    o.fromVersion ?? null,
    o.kind,
    JSON.stringify(input),
    JSON.stringify(stepsFor(o.kind, o.target, o.current)),
    o.startedBy,
    now,
    now,
  );
  // The installed version stays what it was until the catalog step switches it.
  await setInstall(env.DB, t.id, o.packageId, o.fromVersion ?? o.version, o.kind === "install" ? "installing" : o.kind === "uninstall" ? "uninstalling" : "upgrading");
  return (await getJob(env.DB, t.id, id))!;
}

/** Runs a job in the background: in the tenant's installer object when there is one, else after the response. */
export async function startJob(env: Env, ctx: { waitUntil(p: Promise<unknown>): void }, tenantId: string, jobId: string): Promise<void> {
  if (env.INSTALLER) {
    const stub = env.INSTALLER.get(env.INSTALLER.idFromName(tenantId)) as unknown as { start(tenantId: string, jobId: string): Promise<void> };
    await stub.start(tenantId, jobId);
  } else ctx.waitUntil(runJob(env, tenantId, jobId).catch((e) => console.error("job failed", tenantId, jobId, e)));
}

interface Run {
  env: Env;
  t: TenantRow;
  job: JobRow;
  input: JobInput;
  steps: Step[];
  /** The version the job installs (or, for an uninstall, the installed one). */
  target: Loaded;
  plan: InstallPlan;
}

async function save(r: Run, status?: JobStatus): Promise<void> {
  const now = Date.now();
  await run(r.env.DB, "UPDATE jobs SET steps = ?, updated_at = ?, status = coalesce(?, status), ended_at = CASE WHEN ? IS NULL THEN ended_at ELSE ? END WHERE tenant_id = ? AND id = ?", JSON.stringify(r.steps), now, status ?? null, status ?? null, now, r.t.id, r.job.id);
}

const errorOf = (e: unknown): { code: string; message: string } =>
  e instanceof HttpError ? { code: e.code, message: e.message } : e instanceof RootstockApiError ? { code: e.code, message: e.message } : { code: "E_INTERNAL", message: String((e as Error)?.message ?? e) };

/** Runs the steps of a job that are not done yet. Safe to call again for the same job. */
export async function runJob(env: Env, tenantId: string, jobId: string): Promise<JobRow | undefined> {
  const t = await getTenantRow(env.DB, tenantId);
  const job = t && (await getJob(env.DB, tenantId, jobId));
  if (!t || !job || job.status !== "running") return job;
  const target = await loadVersion(env, tenantId, job.package_id, job.kind === "uninstall" ? (job.from_version ?? job.version) : job.version);
  const installed = await installedPackages(env.DB, tenantId);
  const previous = job.from_version && job.kind !== "uninstall" ? { version: job.from_version, apps: (await loadVersion(env, tenantId, job.package_id, job.from_version)).check.apps } : undefined;
  const plan = makePlan({ manifest: target.manifest, apps: target.check.apps, issues: target.check.issues, installed, ...(previous ? { previous } : {}) });
  const r: Run = { env, t, job, input: json<JobInput>(job.input, { approve: [], preTrusted: [], quotas: {}, createRoles: [], previous: {} }), steps: json<Step[]>(job.steps, []), target, plan };

  for (const step of r.steps) {
    if (step.status === "done" || step.status === "skipped") continue;
    step.status = "running";
    await save(r);
    try {
      step.status = (await doStep(r, step)) ? "done" : "skipped";
      await save(r);
    } catch (e) {
      step.status = "failed";
      step.error = errorOf(e);
      await save(r);
      const ok = job.kind === "uninstall" ? false : await compensate(r);
      await finishFailed(r, ok);
      return getJob(env.DB, tenantId, jobId);
    }
  }
  await save(r, "succeeded");
  return getJob(env.DB, tenantId, jobId);
}

async function doStep(r: Run, step: Step): Promise<boolean> {
  const admin = await adminClient(r.env, r.t);
  const id = step.appId!;
  const app = r.target.check.apps.find((a) => a.id === id);
  switch (step.name) {
    case "grant": {
      const g = grantFor(r.plan, id, new Set(r.input.approve));
      const current = await admin.getGrant(id).catch(() => undefined);
      await admin.putGrant(id, { app: toGrant(g.app), delegate: toGrant([...g.delegate, ...g.family]), offline: offlineRequested(app!), note: `${r.job.package_id} ${r.job.version}` }, current ? { ifMatch: current.revision } : {});
      return true;
    }
    case "resources": {
      const resources = app?.rootstock?.manifest.resources;
      const bindings = resources && typeof resources === "object" ? Object.entries(resources as Record<string, { shared?: string }>) : [];
      if (bindings.length === 0) return false;
      await admin.putResources(
        id,
        bindings.map(([binding, res]) => {
          const quota = r.input.quotas[id]?.[binding];
          return { binding, granted: true, ...(quota !== undefined && res.shared === undefined ? { quota } : {}) };
        }),
      );
      return true;
    }
    case "deploy": {
      const decl = r.target.manifest.apps.find((a) => a.id === id)!;
      const zip = r.target.files.get(decl.rootstock!)!;
      const digest = await packageDigest(unpack(zip));
      const history = await admin.listDeployments(id, { limit: 20 }).catch((e) => {
        if (e instanceof RootstockApiError && e.code === "E_NOT_FOUND") return { items: [], active: null };
        throw e;
      });
      const active = history.items.find((d) => d.id === history.active);
      let deployment = active && active.digest === digest ? active : undefined;
      if (!deployment) {
        await admin.putPackage(id, digest, zip as Uint8Array<ArrayBuffer>);
        deployment = await admin.deploy(id, { digest, expectedActive: history.active });
        deployment = await waitActive(admin, id, deployment);
      }
      await run(r.env.DB, "INSERT INTO app_deployments (tenant_id, app_id, package_version, deployment_id, digest, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET deployment_id = excluded.deployment_id, digest = excluded.digest, created_at = excluded.created_at", r.t.id, id, r.job.version, deployment.id, digest, Date.now());
      return true;
    }
    case "rollback": {
      const dep = await first<{ deployment_id: string }>(r.env.DB, "SELECT deployment_id FROM app_deployments WHERE tenant_id = ? AND app_id = ? AND package_version = ?", r.t.id, id, r.job.version);
      if (!dep) throw new HttpError(409, "E_CONFLICT", `${id} was never deployed at ${r.job.version}`);
      const history = await admin.listDeployments(id, { limit: 1 });
      if (history.active === dep.deployment_id) return true;
      await waitActive(admin, id, await admin.rollback(id, { to: dep.deployment_id }));
      return true;
    }
    case "remove": {
      await admin.uninstall(id).catch(ignoreMissing);
      if (r.input.purge) await admin.purgeData(id).catch(ignoreMissing);
      await admin.deleteGrant(id).catch(ignoreMissing);
      return true;
    }
    case "catalog":
      await writeCatalog(r);
      return true;
    case "uncatalog":
      await removeCatalog(r.env, r.t, r.job.package_id, r.target.manifest.apps.map((a) => a.id));
      return true;
  }
  throw new HttpError(500, "E_INTERNAL", "unknown step " + step.name);
}

function ignoreMissing(e: unknown): void {
  if (e instanceof RootstockApiError && (e.code === "E_NOT_FOUND" || e.code === "E_NO_DEPLOYMENT")) return;
  throw e;
}

export async function waitActive(admin: Awaited<ReturnType<typeof adminClient>>, appId: string, d: { id: string; status: string; error?: { code: string; message: string } }) {
  const until = Date.now() + DEPLOY_WAIT_MS;
  let cur = d;
  while (cur.status !== "active" && cur.status !== "failed") {
    if (Date.now() > until) throw new HttpError(504, "E_DEPLOY_TIMEOUT", `${appId}: deployment ${cur.id} is still ${cur.status}`);
    await sleep(1000);
    cur = (await admin.listDeployments(appId, { limit: 20 })).items.find((x) => x.id === cur.id) ?? cur;
  }
  if (cur.status === "failed") throw new HttpError(502, "E_DEPLOY_FAILED", `${appId}: ${cur.error?.message ?? "the deployment failed"}`, { code: cur.error?.code, deployment: cur.id });
  return cur as Awaited<ReturnType<typeof admin.deploy>>;
}

/** Puts the backends this job changed back as they were. */
async function compensate(r: Run): Promise<boolean> {
  const admin = await adminClient(r.env, r.t);
  let ok = true;
  const changed = [...r.steps].reverse().filter((s) => (s.name === "deploy" || s.name === "rollback" || s.name === "grant") && (s.status === "done" || s.status === "failed"));
  const seen = new Set<string>();
  for (const s of changed) {
    const id = s.appId!;
    if (seen.has(id)) continue;
    seen.add(id);
    const undo: Step = { name: "undo", appId: id, status: "running" };
    r.steps.push(undo);
    try {
      const prev = r.input.previous[id] ?? { active: null, grant: null };
      const touchedCode = r.steps.some((x) => x.appId === id && (x.name === "deploy" || x.name === "rollback") && x.status === "done");
      if (touchedCode) {
        if (prev.active) {
          const h = await admin.listDeployments(id, { limit: 1 });
          if (h.active !== prev.active) await waitActive(admin, id, await admin.rollback(id, { to: prev.active }));
        } else await admin.uninstall(id).catch(ignoreMissing);
      }
      if (prev.grant) {
        const cur = await admin.getGrant(id).catch(() => undefined);
        await admin.putGrant(id, { app: prev.grant.app, delegate: prev.grant.delegate, offline: prev.grant.offline, ...(prev.grant.note ? { note: prev.grant.note } : {}) }, cur ? { ifMatch: cur.revision } : {});
      } else await admin.deleteGrant(id).catch(ignoreMissing);
      undo.status = "done";
    } catch (e) {
      undo.status = "failed";
      undo.error = errorOf(e);
      ok = false;
    }
    await save(r);
  }
  return ok;
}

async function finishFailed(r: Run, compensated: boolean): Promise<void> {
  await save(r, compensated ? "compensated" : "failed");
  const db = r.env.DB;
  if (r.job.kind === "install") await run(db, "DELETE FROM installs WHERE tenant_id = ? AND package_id = ?", r.t.id, r.job.package_id);
  else if (r.job.kind === "uninstall") await setInstall(db, r.t.id, r.job.package_id, r.job.from_version ?? r.job.version, "failed");
  else await setInstall(db, r.t.id, r.job.package_id, r.job.from_version!, compensated ? "installed" : "failed");
}

/** Makes the version the installed one: front ends for clients, what the backends declare, administrator trust, suggested roles. */
async function writeCatalog(r: Run): Promise<void> {
  const db = r.env.DB;
  const t = r.t.id;
  const m = r.target.manifest;
  const apps = json<VersionApps>(r.target.row.apps, {});
  const ids = m.apps.map((a) => a.id);
  const previousIds = (await all<{ app_id: string }>(db, "SELECT app_id FROM apps WHERE tenant_id = ? AND package_id = ?", t, m.id)).map((x) => x.app_id);
  const removed = previousIds.filter((id) => !ids.includes(id));
  const writes = [
    stmt(db, "DELETE FROM catalog_apps WHERE tenant_id = ? AND package_id = ?", t, m.id),
    stmt(db, "DELETE FROM apps WHERE tenant_id = ? AND package_id = ?", t, m.id),
    ...[...ids, ...removed].map((id) => stmt(db, "DELETE FROM pretrusted WHERE tenant_id = ? AND app_id = ?", t, id)),
    ...removed.map((id) => stmt(db, "DELETE FROM consents WHERE tenant_id = ? AND app_id = ?", t, id)),
  ];
  const approved = new Set(r.input.approve);
  for (const a of r.target.check.apps) {
    const v = apps[a.id] ?? {};
    if (v.graft) writes.push(stmt(db, "INSERT INTO catalog_apps (tenant_id, app_id, package_id, version, content_hash, r2_key) VALUES (?, ?, ?, ?, ?, ?)", t, a.id, m.id, v.graft.version, v.graft.contentHash, v.graft.key));
    const g = grantFor(r.plan, a.id, approved);
    const scopes = a.rootstock?.manifest.auth && typeof a.rootstock.manifest.auth === "object" ? ((a.rootstock.manifest.auth as { scopes?: unknown }).scopes ?? {}) : {};
    const reasons = Object.fromEntries(g.delegate.flatMap((p) => (m.delegated?.[p] ? [[p, m.delegated[p]!.reason]] : [])));
    writes.push(
      stmt(
        db,
        "INSERT INTO apps (tenant_id, app_id, package_id, name, scopes, delegate, reasons, offline, has_front_end, has_back_end) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        t,
        a.id,
        m.id,
        JSON.stringify(m.name),
        JSON.stringify(scopes),
        JSON.stringify(g.delegate),
        JSON.stringify(reasons),
        offlineRequested(a) ? 1 : 0,
        a.graft ? 1 : 0,
        a.rootstock ? 1 : 0,
      ),
    );
  }
  for (const q of r.input.preTrusted) {
    const [appId, permission] = q.split(" ");
    if (appId && permission && ids.includes(appId)) writes.push(stmt(db, "INSERT OR IGNORE INTO pretrusted (tenant_id, app_id, permission) VALUES (?, ?, ?)", t, appId, permission));
  }
  for (const id of r.input.createRoles) {
    const role = m.roles?.[id];
    if (role) writes.push(stmt(db, "INSERT OR IGNORE INTO roles (tenant_id, id, name, permissions, source) VALUES (?, ?, ?, ?, ?)", t, id, JSON.stringify(role.name ?? id), JSON.stringify(role.permissions), JSON.stringify({ package: m.id, role: id })));
  }
  const now = Date.now();
  writes.push(stmt(db, "UPDATE installs SET version = ?, status = 'installed', updated_at = ? WHERE tenant_id = ? AND package_id = ?", m.version, now, t, m.id));
  writes.push(stmt(db, "UPDATE tenants SET catalog_revision = catalog_revision + 1 WHERE id = ?", t));
  writes.push(stmt(db, "INSERT INTO audit (tenant_id, at, action, actor_type, actor_id, target, data) VALUES (?, ?, ?, 'user', ?, ?, ?)", t, now, "package." + r.job.kind, r.job.started_by, JSON.stringify({ type: "package", id: m.id, label: m.version }), JSON.stringify({ version: m.version, from: r.job.from_version, preTrusted: r.input.preTrusted, approved: r.input.approve })));
  await db.batch(writes);
  await catalogChanged(r.env, t);
}

async function catalogChanged(env: Env, tenantId: string): Promise<void> {
  const rev = await first<{ catalog_revision: number }>(env.DB, "SELECT catalog_revision FROM tenants WHERE id = ?", tenantId);
  await publish(env, tenantId, { to: { all: true }, event: "catalog.changed", data: { revision: rev?.catalog_revision ?? 0 } });
}

export async function removeCatalog(env: Env, t: TenantRow, packageId: string, appIds: string[]): Promise<void> {
  const db = env.DB;
  await db.batch([
    stmt(db, "DELETE FROM catalog_apps WHERE tenant_id = ? AND package_id = ?", t.id, packageId),
    stmt(db, "DELETE FROM apps WHERE tenant_id = ? AND package_id = ?", t.id, packageId),
    ...appIds.flatMap((id) => [stmt(db, "DELETE FROM pretrusted WHERE tenant_id = ? AND app_id = ?", t.id, id), stmt(db, "DELETE FROM consents WHERE tenant_id = ? AND app_id = ?", t.id, id)]),
    stmt(db, "DELETE FROM installs WHERE tenant_id = ? AND package_id = ?", t.id, packageId),
    stmt(db, "UPDATE tenants SET catalog_revision = catalog_revision + 1 WHERE id = ?", t.id),
  ]);
  await catalogChanged(env, t.id);
}

