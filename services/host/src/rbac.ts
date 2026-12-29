/*
 * Who may do what: the permissions a user's roles give, and the ceiling the host signs into a user assertion.
 * Pure functions; permission names are Rootstock's ("app:<appId>:<scope>", "app:<appId>:*", "host:<scope>", "*").
 */
import { parsePermission } from "@bizsnap/manifest";
import { covers, PLATFORM_APP } from "@bizsnap/sdk";

/** What every user may use, whatever their roles. Delegated use of them still needs trust or consent. */
export const BASE_PERMISSIONS: readonly string[] = [
  "host:users.read",
  "host:org.read",
  `app:${PLATFORM_APP}:prefs.self`,
  `app:${PLATFORM_APP}:inbox.read`,
  `app:${PLATFORM_APP}:notify.send`,
  `app:${PLATFORM_APP}:audit.write`,
];

/**
 * Delegated permissions every app has for every user, without asking: low risk, and the platform records who acted
 * from the gateway's principal. The installer puts them in every app's grant.
 */
export const IMPLICIT_DELEGATION: readonly string[] = [`app:${PLATFORM_APP}:audit.write`];

/** The permission of the admin pages and the admin API. Never declared to Rootstock. */
export const ADMIN_PERMISSION = "host:admin";

export function isPermissionName(name: string): boolean {
  return name === "*" || parsePermission(name) !== undefined;
}

/** Whether any of `granted` covers `wanted`. */
export function allows(granted: readonly string[], wanted: string): boolean {
  return granted.some((g) => covers(g, wanted));
}

/**
 * The part of `wanted` that `granted` allows: [wanted] when it is covered as a whole, else the narrower
 * entries of `granted` inside it ("app:x:*" with "app:x:read" granted is ["app:x:read"]).
 */
export function meet(wanted: string, granted: readonly string[]): string[] {
  if (allows(granted, wanted)) return [wanted];
  return granted.filter((g) => g !== wanted && covers(wanted, g));
}

/** Drops entries another entry covers, and duplicates. */
export function compress(perms: Iterable<string>): string[] {
  const list = [...new Set(perms)];
  return list.filter((p) => !list.some((q) => q !== p && covers(q, p))).sort();
}

/** The entries of `perms` about one app, with "*" as "app:<appId>:*". */
export function forApp(perms: readonly string[], appId: string): string[] {
  const out: string[] = [];
  for (const p of perms) {
    if (p === "*") out.push(`app:${appId}:*`);
    else {
      const parsed = parsePermission(p);
      if (parsed?.kind === "app" && parsed.appId === appId) out.push(p);
    }
  }
  return out;
}

/** What an app may do for a user beyond its own functions, and what the user and the administrator decided. */
export interface DelegationState {
  /** The app's auth.requests.delegate, full names. */
  requested: readonly string[];
  /** Allowed by an administrator for every user. */
  preTrusted: readonly string[];
  /** Allowed by this user. */
  consented: readonly string[];
}

/**
 * The delegated permissions that are in effect: requested, allowed by an administrator or the user, and within
 * what the user's roles allow.
 */
export function effectiveDelegation(rbac: readonly string[], d: DelegationState): string[] {
  const roles = [...rbac, ...BASE_PERMISSIONS];
  const trusted = [...d.preTrusted, ...d.consented];
  const out: string[] = [];
  for (const r of d.requested) {
    if (!isPermissionName(r)) continue;
    for (const t of trusted) {
      const candidate = covers(t, r) ? r : covers(r, t) ? t : undefined;
      if (candidate !== undefined) out.push(...meet(candidate, roles));
    }
  }
  return compress(out);
}

/** Requested permissions no dialog can give: the user's roles do not allow any of them. */
export function unavailableDelegation(rbac: readonly string[], requested: readonly string[]): string[] {
  const roles = [...rbac, ...BASE_PERMISSIONS];
  return requested.filter((r) => !isPermissionName(r) || meet(r, roles).length === 0);
}

export interface CeilingInput {
  /** The union of the user's roles' permissions (BASE_PERMISSIONS are added). */
  rbac: readonly string[];
  /** The app whose backend the token is for. */
  target: string;
  /** The app the request comes through; absent when the Shell itself calls. */
  azp?: string;
  /** The delegation of the acting app (azp, or the target when azp is absent). */
  delegation: DelegationState;
  /** The other apps of the acting app's package: their functions are the user's roles' to give, like its own. */
  packageApps?: readonly string[];
}

/**
 * The user's ceiling for one token. When the target is the acting app or another app of its package: the functions
 * of every app of that package the roles allow (apps of one package call each other with the user's roles, without
 * asking). Then the acting app's delegated permissions in effect. Only what the acting app can reach, so that
 * tokens stay small.
 */
export function ceiling(input: CeilingInput): string[] {
  const roles = [...input.rbac, ...BASE_PERMISSIONS];
  const actor = input.azp ?? input.target;
  const family = [actor, ...(input.packageApps ?? [])];
  const own = family.includes(input.target) ? family.flatMap((id) => forApp(roles, id)) : [];
  const granted = [...own, ...effectiveDelegation(input.rbac, input.delegation)];
  // The implicit delegation rides along; on its own it does not make a token.
  if (granted.length === 0) return [];
  const implicit = actor === PLATFORM_APP ? [] : IMPLICIT_DELEGATION.flatMap((p) => meet(p, roles));
  return compress([...granted, ...implicit]);
}

/**
 * Whether an app has a permission for a user now: functions of its own package by the user's roles, anything else
 * by the delegation in effect.
 */
export function hasPermission(rbac: readonly string[], appId: string, permission: string, d: DelegationState, packageApps: readonly string[] = []): boolean {
  const parsed = parsePermission(permission);
  if (parsed?.kind === "app" && (parsed.appId === appId || packageApps.includes(parsed.appId))) return allows([...rbac, ...BASE_PERMISSIONS], permission);
  if (allows(IMPLICIT_DELEGATION, permission)) return allows([...rbac, ...BASE_PERMISSIONS], permission);
  return allows(effectiveDelegation(rbac, d), permission);
}

/** Whether a permission is one the app asked for (so a user may allow it). */
export function isRequested(requested: readonly string[], permission: string): boolean {
  return requested.some((r) => covers(r, permission));
}

/** Rootstock's permission objects for a list of names (consents). */
export function toRootstockPermissions(perms: readonly string[]): { resource: string; access: string[] }[] {
  const byResource = new Map<string, Set<string>>();
  const add = (resource: string, access: string) => byResource.set(resource, (byResource.get(resource) ?? new Set()).add(access));
  for (const p of perms) {
    if (p === "*") add("*", "*");
    const parsed = parsePermission(p);
    if (parsed?.kind === "app") add(`app:${parsed.appId}`, parsed.scope);
    else if (parsed?.kind === "host") add(`host:${parsed.scope}`, "call");
  }
  return [...byResource].map(([resource, access]) => ({ resource, access: [...access] }));
}
