/*
 * The delegated permissions of an app for a user: what it asks for, what an administrator and the user allowed,
 * and the offline consent Rootstock keeps in step with them.
 */
import type { Localized } from "@bizsnap/manifest";
import type { Env } from "./env.js";
import { all, json } from "./db.js";
import { getApp, iso, packageApps, userPermissions, type AppRow, type TenantRow } from "./model.js";
import { PLATFORM_APP } from "@bizsnap/sdk";
import { ceiling, effectiveDelegation, forApp, unavailableDelegation, toRootstockPermissions, type DelegationState } from "./rbac.js";
import { adminClient } from "./rootstock.js";

/** A deny without "do not ask again" holds this long. */
export const DENY_QUIET_MS = 10 * 60_000;

export interface Answers {
  consented: { permission: string; at: number }[];
  denied: string[];
}

export const ANSWERS_SQL = "SELECT permission, state, remember, at FROM consents WHERE tenant_id = ? AND user_id = ? AND app_id = ? ORDER BY permission";
export const PRETRUSTED_SQL = "SELECT permission FROM pretrusted WHERE tenant_id = ? AND app_id = ? ORDER BY permission";

export async function answers(db: D1Database, tenantId: string, userId: string, appId: string, now = Date.now()): Promise<Answers> {
  return answersFrom(await all<ConsentRow>(db, ANSWERS_SQL, tenantId, userId, appId), now);
}

export type ConsentRow = { permission: string; state: string; remember: number; at: number };

export function answersFrom(rows: ConsentRow[], now = Date.now()): Answers {
  return {
    consented: rows.filter((r) => r.state === "allow").map((r) => ({ permission: r.permission, at: r.at })),
    denied: rows.filter((r) => r.state === "deny" && (r.remember === 1 || now - r.at < DENY_QUIET_MS)).map((r) => r.permission),
  };
}

export async function preTrusted(db: D1Database, tenantId: string, appId: string): Promise<string[]> {
  return (await all<{ permission: string }>(db, PRETRUSTED_SQL, tenantId, appId)).map((r) => r.permission);
}

export const requestedOf = (app: AppRow | undefined): string[] => json<string[]>(app?.delegate, []);

export async function delegationState(db: D1Database, tenantId: string, userId: string, app: AppRow | undefined): Promise<DelegationState & { denied: string[] }> {
  if (!app) return { requested: [], preTrusted: [], consented: [], denied: [] };
  const a = await answers(db, tenantId, userId, app.app_id);
  return { requested: requestedOf(app), preTrusted: await preTrusted(db, tenantId, app.app_id), consented: a.consented.map((x) => x.permission), denied: a.denied };
}

/** GET /api/permissions?app=: the app's delegated permissions for the user. */
export async function appPermissions(db: D1Database, tenantId: string, userId: string, rbac: string[], appId: string, reasons: Record<string, Localized> = {}) {
  const app = await getApp(db, tenantId, appId);
  const requested = requestedOf(app);
  const pre = app ? await preTrusted(db, tenantId, appId) : [];
  const a = app ? await answers(db, tenantId, userId, appId) : { consented: [], denied: [] };
  const state: DelegationState = { requested, preTrusted: pre, consented: a.consented.map((x) => x.permission) };
  return {
    app: appId,
    requested: requested.map((permission) => ({ permission, ...(reasons[permission] ? { reason: reasons[permission] } : {}) })),
    granted: effectiveDelegation(rbac, state),
    preTrusted: pre,
    consented: a.consented.map((x) => ({ permission: x.permission, at: iso(x.at) })),
    denied: a.denied,
    unavailable: unavailableDelegation(rbac, requested),
  };
}

/**
 * Keeps Rootstock's offline consent of a user for an app in step with the user's roles and answers: the ceiling
 * the app would get for its own backend. Removed when the app asks for no offline use or nothing is left.
 */
export async function syncOfflineConsent(env: Env, t: TenantRow, userId: string, appId: string): Promise<void> {
  const app = await getApp(env.DB, t.id, appId);
  if (!app || app.offline !== 1 || app.has_back_end !== 1) return;
  const rbac = await userPermissions(env.DB, t.id, userId);
  const a = await answers(env.DB, t.id, userId, appId);
  const admin = await adminClient(env, t);
  // Offline use needs the user's own answer: an administrator's trust alone does not make it.
  if (a.consented.length === 0) {
    await admin.deleteConsent(userId, appId).catch(() => {});
    return;
  }
  const c = ceiling({ rbac, target: appId, delegation: { requested: requestedOf(app), preTrusted: await preTrusted(env.DB, t.id, appId), consented: a.consented.map((x) => x.permission) }, packageApps: await packageApps(env.DB, t.id, appId) });
  if (c.length === 0) await admin.deleteConsent(userId, appId).catch(() => {});
  else await admin.putConsent(userId, appId, { scopes: toRootstockPermissions(c), offline: true });
}

/** After a user's roles changed: every app with an offline consent of theirs. */
export async function syncUserOfflineConsents(env: Env, t: TenantRow, userId: string): Promise<void> {
  const apps = await all<{ app_id: string }>(env.DB, "SELECT DISTINCT c.app_id FROM consents c JOIN apps a ON a.tenant_id = c.tenant_id AND a.app_id = c.app_id WHERE c.tenant_id = ? AND c.user_id = ? AND a.offline = 1", t.id, userId);
  for (const a of apps) await syncOfflineConsent(env, t, userId, a.app_id).catch((e) => console.error("offline consent sync failed", t.id, userId, a.app_id, e));
}

/** The installed apps some of `perms` (a user's or a role's) let a user use. The platform app is everyone's. */
export async function appsAllowed(db: D1Database, tenantId: string, perms: readonly string[]): Promise<string[]> {
  const apps = await all<{ app_id: string }>(db, "SELECT app_id FROM apps WHERE tenant_id = ? AND app_id != ? ORDER BY app_id", tenantId, PLATFORM_APP);
  return apps.map((a) => a.app_id).filter((id) => forApp(perms, id).length > 0);
}

/**
 * After a change of roles: the apps of `candidates` the user's roles no longer let them use, with their tokens for and
 * through those apps voided at once (they would live out their five minutes), and the apps answered.
 */
export async function revokeLostApps(env: Env, t: TenantRow, userId: string, candidates: readonly string[]): Promise<string[]> {
  if (candidates.length === 0) return [];
  const now = await userPermissions(env.DB, t.id, userId);
  const lost = candidates.filter((id) => forApp(now, id).length === 0);
  if (lost.length) await (await adminClient(env, t)).revokeUser(userId, undefined, lost).catch((e) => console.error("rootstock revokeUser failed", t.id, userId, lost, e));
  return lost;
}
