/*
 * The Rootstock side of a tenant: its signing key, the token client (user assertions → access tokens) and the
 * admin client. Clients are kept per isolate.
 */
import { createAdminClient, createOperatorClient, createTokenClient, importSigningKey, RootstockApiError, signAdminJwt, type AdminClient, type SigningKey, type TokenClient } from "@graftweb/rootstock-host";
import type { HostScopes } from "@graftweb/rootstock-protocol";
import type { Ctx } from "./context.js";
import type { Env } from "./env.js";
import { HttpError } from "./errors.js";
import { HOST_API } from "./host-api-doc.js";
import { unseal } from "./crypto.js";
import type { TenantRow } from "./model.js";

export const trimUrl = (u: string) => u.replace(/\/+$/, "");
export const issuerOf = (env: Env, tenantId: string) => `${trimUrl(env.ISSUER_BASE)}/t/${tenantId}`;
export const gatewayOf = (env: Env, tenantId: string) => `${trimUrl(env.ROOTSTOCK_URL)}/${tenantId}`;

/** The scopes the host backend offers apps (PUT /v1/host-scopes). "admin" is not among them on purpose. */
export const HOST_SCOPES: HostScopes = {
  "users.read": { description: "Read the user directory", principals: ["user", "app"] },
  "org.read": { description: "Read the organization units", principals: ["user", "app"] },
  push: { description: "Push live events to users", principals: ["app"] },
};

/** JSON with object keys sorted, to compare what Rootstock keeps with what this build declares. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (v && typeof v === "object") return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonical((v as Record<string, unknown>)[k])).join(",") + "}";
  return JSON.stringify(v);
}

/** Declares the host scopes and describes the host API in the tenant's Rootstock, unless they are so already. */
export async function describeHost(env: Env, t: TenantRow): Promise<void> {
  const admin = await adminClient(env, t);
  const [scopes, api] = await Promise.all([admin.getHostScopes().catch(() => undefined), admin.getHostApi().catch(() => undefined)]);
  if (canonical(scopes) !== canonical(HOST_SCOPES)) await admin.putHostScopes(HOST_SCOPES);
  if (canonical(api) !== canonical(HOST_API)) await admin.putHostApi(HOST_API);
}

export function fetcherOf(env: Env): typeof fetch {
  const binding = env.ROOTSTOCK;
  return binding ? ((input: RequestInfo | URL, init?: RequestInit) => binding.fetch(input as RequestInfo, init as RequestInit)) as typeof fetch : (input, init) => fetch(input, init);
}

interface TenantClients {
  sealed: string;
  key: Promise<SigningKey>;
  tokens?: TokenClient;
  admin?: AdminClient;
}

const clients = new Map<string, TenantClients>();

function entry(env: Env, t: TenantRow): TenantClients {
  let e = clients.get(t.id);
  if (!e || e.sealed !== t.signing_key) {
    e = { sealed: t.signing_key, key: unseal(env.KEY_ENCRYPTION_KEY, t.id, t.signing_key).then((jwk) => importSigningKey(JSON.parse(jwk))) };
    clients.set(t.id, e);
  }
  return e;
}

export async function tokenClient(env: Env, t: TenantRow): Promise<TokenClient> {
  const e = entry(env, t);
  e.tokens ??= createTokenClient({ url: env.ROOTSTOCK_URL, issuer: issuerOf(env, t.id), key: await e.key, fetch: fetcherOf(env) });
  return e.tokens;
}

export async function adminClient(env: Env, t: TenantRow): Promise<AdminClient> {
  const e = entry(env, t);
  e.admin ??= createAdminClient({ url: env.ROOTSTOCK_URL, tenantId: t.id, key: await e.key, fetch: fetcherOf(env) });
  return e.admin;
}

export function operatorClient(env: Env) {
  if (!env.ROOTSTOCK_OPERATOR_KEY) throw new HttpError(500, "E_CONFIG", "ROOTSTOCK_OPERATOR_KEY is not set");
  return createOperatorClient({ url: env.ROOTSTOCK_URL, operatorKey: env.ROOTSTOCK_OPERATOR_KEY, fetch: fetcherOf(env) });
}

/** Forget a tenant's clients (its key changed, or it was deleted). */
export function dropClients(tenantId: string): void {
  clients.delete(tenantId);
}

/** A Rootstock failure as 502 E_UPSTREAM, with the gateway's code. */
export function upstream(e: unknown): HttpError {
  if (e instanceof HttpError) return e;
  if (e instanceof RootstockApiError) return new HttpError(502, "E_UPSTREAM", e.message, { code: e.code, status: e.httpStatus, ...(e.requestId ? { requestId: e.requestId } : {}), ...(e.detail ? { detail: e.detail } : {}) });
  return new HttpError(502, "E_UPSTREAM", "Rootstock is unreachable: " + ((e as Error)?.message ?? String(e)));
}

/**
 * A call that changes nothing, tried once more when Rootstock fails with a 5xx or cannot be reached (a deployment of
 * the gateway, a Durable Object being reset).
 */
export async function idempotent<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof RootstockApiError && e.httpStatus < 500) throw e;
    return await f();
  }
}

export async function call<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    throw upstream(e);
  }
}

/**
 * Calls an app's backend through the gateway as the host (an admin JWT: principal "host", every scope), for what
 * only the host may do there, such as reading the platform app's business audit.
 */
export async function asHost(c: Ctx, appId: string, path: string, init: RequestInit = {}): Promise<Response> {
  const env = c.env;
  const t = c.get("tenant");
  const e = entry(env, t);
  const jwt = await signAdminJwt(await e.key, { tenantId: t.id, url: env.ROOTSTOCK_URL });
  const headers = new Headers(init.headers);
  headers.set("authorization", "Bearer " + jwt);
  const res = await fetcherOf(env)(`${gatewayOf(env, t.id)}/${appId}${path}`, { ...init, headers });
  const timing = res.headers.get("server-timing");
  if (timing) c.set("upstreamTiming", [...(c.get("upstreamTiming") ?? []), timing]);
  return res;
}
