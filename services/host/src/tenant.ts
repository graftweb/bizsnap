import type { Env } from "./env.js";
import { HttpError, notFound } from "./errors.js";
import { first } from "./db.js";
import type { TenantRow } from "./model.js";
import { RESERVED_TENANT_IDS, TENANT_ID } from "./validate.js";

/** The tenant a request is for, from its host name, a development header, or the single tenant. */
export function tenantIdOf(env: Env, request: Request): string | undefined {
  const mode = env.TENANT_MODE ?? "single";
  if (mode === "subdomain") {
    const host = new URL(request.url).hostname.toLowerCase();
    const base = (env.BASE_DOMAIN ?? "").toLowerCase().replace(/^\./, "");
    if (!base || !host.endsWith("." + base)) return undefined;
    const label = host.slice(0, -(base.length + 1));
    return TENANT_ID.test(label) && !RESERVED_TENANT_IDS.has(label) ? label : undefined;
  }
  if (mode === "header") {
    const h = request.headers.get("x-bizsnap-tenant")?.trim().toLowerCase();
    if (h) return TENANT_ID.test(h) ? h : undefined;
  }
  return env.DEFAULT_TENANT || undefined;
}

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** "header" mode lets the caller pick the tenant: for development, and previews that ask for it (ALLOW_HEADER_TENANT). */
export function assertTenantMode(env: Env, request: Request): void {
  if (env.TENANT_MODE !== "header" || env.ALLOW_HEADER_TENANT === "1" || LOCAL.has(new URL(request.url).hostname)) return;
  throw new HttpError(500, "E_CONFIG", 'TENANT_MODE "header" is for development; a preview deployment needs ALLOW_HEADER_TENANT=1');
}

export async function loadTenant(env: Env, request: Request): Promise<TenantRow> {
  const id = tenantIdOf(env, request);
  const t = id ? await first<TenantRow>(env.DB, "SELECT * FROM tenants WHERE id = ?", id) : undefined;
  if (!t) throw notFound("no such tenant");
  return t;
}

/** The public origin of a tenant's Shell (and host API). */
export function publicOrigin(env: Env, tenantId: string): string {
  if (env.TENANT_MODE === "subdomain" && env.BASE_DOMAIN) return `https://${tenantId}.${env.BASE_DOMAIN.replace(/^\./, "")}`;
  return (env.PUBLIC_URL ?? env.ISSUER_BASE).replace(/\/+$/, "");
}
