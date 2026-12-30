/*
 * What installing a package version means for a tenant: which apps change, which permissions are given at once
 * and which need an administrator, what users may be asked for, secrets, resources, routes and dependencies.
 * Pure: the caller passes in the tenant's state.
 */
import type { BizSnapManifest, CheckedApp, Localized, ManifestIssue, RouteDecl } from "@bizsnap/manifest";
import { parsePermission } from "@bizsnap/manifest";
import { PLATFORM_APP } from "@bizsnap/sdk";
import { satisfies } from "./semver.js";
import { IMPLICIT_DELEGATION } from "../rbac.js";

/** The platform version packages declare in requires.bizsnap. */
export const PLATFORM_VERSION = "1.0.0";

/** Scopes of the platform app any app may use with its own identity. The others need an administrator. */
export const PLATFORM_APP_SCOPES: readonly string[] = ["notify.send", "audit.write"];

export interface InstalledPackage {
  id: string;
  version: string;
  manifest: BizSnapManifest;
}

export interface PlanPermission {
  appId: string;
  permission: string;
  /** Not given to this app by the installed version. */
  new: boolean;
  kind: "app" | "delegate";
  /** Approved by an administrator for the installed version (planFor; only for what needs approval). */
  approved?: boolean;
}

export interface InstallPlan {
  package: { id: string; version: string; name: Localized };
  from?: string;
  apps: { appId: string; frontEnd: boolean; backEnd: boolean; change: "add" | "update" | "remove" | "same" }[];
  appPermissions: PlanPermission[];
  needsApproval: PlanPermission[];
  /** preTrusted: trusted for every user now (planFor). */
  delegated: (PlanPermission & { reason?: Localized; preTrustable: boolean; preTrusted?: boolean })[];
  secrets: { appId: string; name: string; required: boolean; reason?: string; set: boolean }[];
  resources: { appId: string; binding: string; type: string; quota?: number | string }[];
  roles: { id: string; name?: Localized; permissions: string[] }[];
  routes: { path: string; app: string; conflict?: string }[];
  missingDependencies: { id: string; range: string; installed?: string }[];
  frontEnd: { appId: string; uses: string[]; permissions: string[]; csp?: unknown }[];
  issues: ManifestIssue[];
  blocking: string[];
}

export interface PlanInput {
  manifest: BizSnapManifest;
  apps: CheckedApp[];
  issues: ManifestIssue[];
  /** Every package installed in the tenant (this one included, at its installed version). */
  installed: InstalledPackage[];
  /** The apps of the installed version of this package, with what their backends asked for. */
  previous?: { version: string; apps: CheckedApp[] };
  /** Secret names already set, by app. */
  secretsSet?: Record<string, string[]>;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** What an app's backend asks for with its own identity, as permission strings: app/host scopes, shared resources, egress and public paths. */
export function appRequests(app: CheckedApp): string[] {
  const m = app.rootstock?.manifest;
  if (!m) return [];
  const auth = isObj(m.auth) ? m.auth : {};
  const requests = isObj(auth.requests) ? auth.requests : {};
  const out = new Set<string>(strings(requests.app));
  for (const r of Object.values(isObj(m.resources) ? m.resources : {})) {
    if (isObj(r) && typeof r.shared === "string" && (r.type === "kv" || r.type === "blob")) out.add(`infra:${r.type}:${r.shared}#${r.access === "rw" ? "rw" : "r"}`);
  }
  for (const o of strings(m.egress)) out.add("net:" + o);
  for (const p of strings(auth.public)) out.add("public:" + p);
  return [...out];
}

export function delegateRequests(app: CheckedApp): string[] {
  return app.rootstock?.delegate ?? [];
}

export function offlineRequested(app: CheckedApp): boolean {
  const auth = app.rootstock?.manifest.auth;
  return isObj(auth) && isObj(auth.requests) && auth.requests.offline === true;
}

interface Context {
  packageId: string;
  ownApps: Set<string>;
  requires: Record<string, string>;
  /** App id → the package that installed it. */
  appPackage: Map<string, InstalledPackage>;
}

/** Whether a scope of another package's app is open to this package: it depends on that package, which exports the scope. */
function exported(ctx: Context, appId: string, scope: string): boolean {
  const pkg = ctx.appPackage.get(appId);
  if (!pkg || pkg.id === ctx.packageId || !(pkg.id in ctx.requires)) return false;
  return (pkg.manifest.exports?.scopes ?? []).some((s) => s === `app:${appId}:${scope}` || s === `app:${appId}:*`);
}

/** Whether an application permission is given at install without an administrator's say. */
export function autoGranted(ctx: Context, permission: string): boolean {
  if (permission.startsWith("net:") || permission.startsWith("public:")) return true;
  if (permission.startsWith("infra:")) {
    const name = permission.split("#")[0]!.split(":").slice(2).join(":");
    return name.startsWith(ctx.packageId + "/") || name.startsWith(ctx.packageId + ".");
  }
  const p = parsePermission(permission);
  if (!p || p.kind === "host") return false;
  if (ctx.ownApps.has(p.appId)) return true;
  if (p.appId === PLATFORM_APP) return p.scope !== "*" && PLATFORM_APP_SCOPES.includes(p.scope);
  return p.scope !== "*" && exported(ctx, p.appId, p.scope);
}

/** Whether a delegated permission may be given at all without an administrator's say (users still allow it). */
export function delegable(ctx: Context, permission: string): boolean {
  const p = parsePermission(permission);
  if (!p) return false;
  if (p.kind === "host" || ctx.ownApps.has(p.appId) || p.appId === PLATFORM_APP) return true;
  return p.scope !== "*" && exported(ctx, p.appId, p.scope);
}

function overlaps(a: string, b: string): boolean {
  return a === b || a.startsWith(b + "/") || b.startsWith(a + "/");
}

export function plan(input: PlanInput): InstallPlan {
  const m = input.manifest;
  const others = input.installed.filter((p) => p.id !== m.id);
  const ctx: Context = {
    packageId: m.id,
    ownApps: new Set(m.apps.map((a) => a.id)),
    requires: m.requires?.packages ?? {},
    appPackage: new Map(others.flatMap((p) => p.manifest.apps.map((a) => [a.id, p] as const))),
  };
  const prevApps = new Map((input.previous?.apps ?? []).map((a) => [a.id, a]));

  const apps: InstallPlan["apps"] = input.apps.map((a) => {
    const before = prevApps.get(a.id);
    const change = !before ? "add" : JSON.stringify([before.graft?.manifest, before.rootstock?.manifest]) === JSON.stringify([a.graft?.manifest, a.rootstock?.manifest]) ? "same" : "update";
    return { appId: a.id, frontEnd: a.graft !== undefined, backEnd: a.rootstock !== undefined, change };
  });
  for (const [id, a] of prevApps) if (!ctx.ownApps.has(id)) apps.push({ appId: id, frontEnd: a.graft !== undefined, backEnd: a.rootstock !== undefined, change: "remove" });

  const appPermissions: PlanPermission[] = [];
  const needsApproval: PlanPermission[] = [];
  const delegated: InstallPlan["delegated"] = [];
  for (const a of input.apps) {
    const before = prevApps.get(a.id);
    const prevApp = new Set(before ? appRequests(before) : []);
    const prevDelegate = new Set(before ? delegateRequests(before) : []);
    for (const p of appRequests(a)) (autoGranted(ctx, p) ? appPermissions : needsApproval).push({ appId: a.id, permission: p, new: !prevApp.has(p), kind: "app" });
    for (const p of delegateRequests(a)) {
      // Every app has the implicit delegation; there is nothing to decide about it.
      if (IMPLICIT_DELEGATION.includes(p)) continue;
      const entry = { appId: a.id, permission: p, new: !prevDelegate.has(p), kind: "delegate" as const };
      if (!delegable(ctx, p)) needsApproval.push(entry);
      const reason = m.delegated?.[p]?.reason;
      delegated.push({ ...entry, ...(reason !== undefined ? { reason } : {}), preTrustable: delegable(ctx, p) });
    }
  }

  const secrets: InstallPlan["secrets"] = [];
  const resources: InstallPlan["resources"] = [];
  for (const a of input.apps) {
    const rm = a.rootstock?.manifest;
    if (!rm) continue;
    for (const s of Array.isArray(rm.secrets) ? rm.secrets : []) {
      if (!isObj(s) || typeof s.name !== "string") continue;
      secrets.push({ appId: a.id, name: s.name, required: s.required === true, ...(typeof s.reason === "string" ? { reason: s.reason } : {}), set: (input.secretsSet?.[a.id] ?? []).includes(s.name) });
    }
    for (const [binding, r] of Object.entries(isObj(rm.resources) ? rm.resources : {})) {
      // Shared and readFrom bindings use another app's storage (and its quota); queues have none.
      if (!isObj(r) || typeof r.type !== "string" || r.shared !== undefined || r.readFrom !== undefined || r.type === "queue") continue;
      resources.push({ appId: a.id, binding, type: r.type, ...(typeof r.quota === "number" || typeof r.quota === "string" ? { quota: r.quota } : {}) });
    }
  }

  const routes: InstallPlan["routes"] = (m.routes ?? []).map((r: RouteDecl) => {
    const clash = others.find((p) => (p.manifest.routes ?? []).some((o) => overlaps(o.path, r.path)));
    return { path: r.path, app: r.app, ...(clash ? { conflict: clash.id } : {}) };
  });

  const installedVersions = new Map(input.installed.map((p) => [p.id, p.version]));
  const missingDependencies: InstallPlan["missingDependencies"] = [];
  for (const [id, range] of Object.entries(ctx.requires)) {
    const v = installedVersions.get(id);
    if (!v || !satisfies(v, range)) missingDependencies.push({ id, range, ...(v ? { installed: v } : {}) });
  }

  const frontEnd: InstallPlan["frontEnd"] = input.apps
    .filter((a) => a.graft)
    .map((a) => {
      const g = a.graft!.manifest;
      const uses = isObj(g.uses) ? [...strings(g.uses.methods), ...strings(g.uses.events).map((e) => "event:" + e)] : [];
      const permissions = Array.isArray(g.permissions) ? strings(g.permissions) : isObj(g.permissions) ? Object.keys(g.permissions) : [];
      return { appId: a.id, uses, permissions, ...(g.csp !== undefined ? { csp: g.csp } : {}) };
    });

  const blocking: string[] = [];
  for (const i of input.issues) if (i.severity === "error") blocking.push(`${i.path}: ${i.message}`);
  for (const r of routes) if (r.conflict) blocking.push(`route ${r.path} overlaps a route of ${r.conflict}`);
  for (const d of missingDependencies) blocking.push(`needs ${d.id} ${d.range}${d.installed ? `, ${d.installed} is installed` : ", which is not installed"}`);
  if (m.requires?.bizsnap && !satisfies(PLATFORM_VERSION, m.requires.bizsnap)) blocking.push(`needs BizSnap ${m.requires.bizsnap}, this is ${PLATFORM_VERSION}`);

  return {
    package: { id: m.id, version: m.version, name: m.name },
    ...(input.previous ? { from: input.previous.version } : {}),
    apps,
    appPermissions,
    needsApproval,
    delegated,
    secrets,
    resources,
    roles: Object.entries(m.roles ?? {}).map(([id, r]) => ({ id, ...(r.name !== undefined ? { name: r.name } : {}), permissions: r.permissions })),
    routes,
    missingDependencies,
    frontEnd,
    issues: input.issues,
    blocking,
  };
}

/** "<appId> <permission>", the way install requests name a permission of one app. */
export const qualified = (p: { appId: string; permission: string }) => `${p.appId} ${p.permission}`;

/**
 * The grant to write for one app: what is given at once, plus what the administrator approved. `delegate` is
 * what users are asked for; `family` what the app may use for a user without asking: the other backends of its
 * package (by the user's roles) and the implicit delegation of every app (business audit). Both go into the
 * grant's delegate.
 */
export function grantFor(p: InstallPlan, appId: string, approved: ReadonlySet<string>): { app: string[]; delegate: string[]; family: string[] } {
  const ok = (x: PlanPermission) => x.appId === appId && (!p.needsApproval.some((n) => n.appId === x.appId && n.permission === x.permission && n.kind === x.kind) || approved.has(qualified(x)));
  return {
    app: [...p.appPermissions.filter((x) => x.appId === appId), ...p.needsApproval.filter((x) => x.kind === "app")].filter(ok).map((x) => x.permission),
    delegate: p.delegated.filter(ok).map((x) => x.permission),
    family: [...p.apps.filter((a) => a.backEnd && a.change !== "remove" && a.appId !== appId).map((a) => `app:${a.appId}:*`), ...IMPLICIT_DELEGATION],
  };
}

/** Permission strings as Rootstock grant entries. */
export function toGrant(perms: readonly string[]): { resource: string; access: string[] }[] {
  const by = new Map<string, Set<string>>();
  const add = (resource: string, ...access: string[]) => {
    const s = by.get(resource) ?? new Set<string>();
    for (const a of access) s.add(a);
    by.set(resource, s);
  };
  for (const p of perms) {
    if (p.startsWith("net:")) add(p, "fetch");
    else if (p.startsWith("public:")) add(p, "anonymous");
    else if (p.startsWith("infra:")) {
      const [resource, mode] = p.split("#") as [string, string | undefined];
      add(resource, ...(mode === "rw" ? ["r", "w"] : ["r"]));
    } else {
      const parsed = parsePermission(p);
      if (parsed?.kind === "app") add(`app:${parsed.appId}`, parsed.scope);
      else if (parsed?.kind === "host") add(`host:${parsed.scope}`, "call");
    }
  }
  return [...by].map(([resource, access]) => ({ resource, access: [...access] }));
}
