import { ApiError } from "../api/http";
import type {
  AdminTenant,
  AdminUser,
  AuditQuery,
  AuditRecord,
  InstallJob,
  InstallPlan,
  InstallRequest,
  NewUser,
  OrgUnit,
  PackageDetail,
  PackageSummary,
  Page,
  PermissionChoice,
  PrefDefault,
  Role,
  RootstockView,
  TenantSettings,
  UploadResult,
  UserChange,
} from "./types";

const enc = encodeURIComponent;

function query(params: object): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  const s = q.toString();
  return s ? "?" + s : "";
}

/** The admin API of the host backend (/api/admin), same origin, with the session cookie. */
export function adminApi(base = "/api", fetcher: typeof fetch = (...a) => fetch(...a)) {
  const req = async <T>(method: string, path: string, body?: unknown, raw?: Blob | ArrayBuffer | Uint8Array): Promise<T> => {
    const headers: Record<string, string> = { accept: "application/json" };
    const init: RequestInit = { method, credentials: "same-origin", headers };
    if (raw !== undefined) {
      init.body = raw as BodyInit;
      headers["content-type"] = "application/octet-stream";
    } else if (body !== undefined) {
      init.body = JSON.stringify(body);
      headers["content-type"] = "application/json";
    }
    const res = await fetcher(base + path, init);
    if (res.status === 204) return undefined as T;
    // Anything but JSON (the dev server's index.html, without a host backend behind it) means there is no backend.
    if (!(res.headers.get("content-type") ?? "").includes("json")) throw new ApiError(404, "E_NO_BACKEND", "the host backend is not reachable");
    const json = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string; detail?: Record<string, unknown> } } | null;
    if (!res.ok) throw new ApiError(res.status, json?.error?.code ?? "HTTP_" + res.status, json?.error?.message ?? res.statusText, json?.error?.detail);
    return json as T;
  };
  const a = "/admin";
  return {
    users: {
      list: (q: { q?: string; role?: string; status?: string; cursor?: string; limit?: number } = {}) => req<Page<AdminUser>>("GET", `${a}/users${query(q)}`),
      get: (id: string) => req<AdminUser>("GET", `${a}/users/${enc(id)}`),
      create: (u: NewUser) => req<AdminUser>("POST", `${a}/users`, u),
      update: (id: string, change: UserChange) => req<AdminUser>("PATCH", `${a}/users/${enc(id)}`, change),
      resetPassword: (id: string, password: string) => req<void>("POST", `${a}/users/${enc(id)}/password`, { password }),
      remove: (id: string) => req<void>("DELETE", `${a}/users/${enc(id)}`),
    },
    roles: {
      list: () => req<{ items: Role[] }>("GET", `${a}/roles`).then((r) => r.items),
      create: (r: Pick<Role, "id" | "name" | "permissions"> & { description?: Role["description"] }) => req<Role>("POST", `${a}/roles`, r),
      update: (id: string, change: Partial<Pick<Role, "name" | "description" | "permissions">> & { revision: number }) => req<Role>("PATCH", `${a}/roles/${enc(id)}`, change),
      remove: (id: string) => req<void>("DELETE", `${a}/roles/${enc(id)}`),
      permissions: () => req<{ items: PermissionChoice[] }>("GET", `${a}/permissions`).then((r) => r.items),
    },
    orgUnits: {
      list: () => req<{ items: OrgUnit[] }>("GET", `${a}/org-units`).then((r) => r.items),
      create: (u: { name: string; parentId?: string }) => req<OrgUnit>("POST", `${a}/org-units`, u),
      update: (id: string, change: { name?: string; parentId?: string | null }) => req<OrgUnit>("PATCH", `${a}/org-units/${enc(id)}`, change),
      remove: (id: string) => req<void>("DELETE", `${a}/org-units/${enc(id)}`),
    },
    packages: {
      list: () => req<{ items: PackageSummary[] }>("GET", `${a}/packages`).then((r) => r.items),
      get: (id: string) => req<PackageDetail>("GET", `${a}/packages/${enc(id)}`),
      upload: (file: Blob | ArrayBuffer | Uint8Array) => req<UploadResult>("POST", `${a}/packages`, undefined, file),
      plan: (id: string, version: string) => req<InstallPlan>("GET", `${a}/packages/${enc(id)}/plan${query({ version })}`),
      install: (id: string, r: InstallRequest) => req<InstallJob>("POST", `${a}/packages/${enc(id)}/install`, r),
      rollback: (id: string, version: string) => req<InstallJob>("POST", `${a}/packages/${enc(id)}/rollback`, { version }),
      uninstall: (id: string, purge = false) => req<InstallJob>("DELETE", `${a}/packages/${enc(id)}${query({ purge: purge ? "true" : undefined })}`),
      delegated: (id: string) => req<{ items: { appId: string; permission: string; preTrusted: boolean }[] }>("GET", `${a}/packages/${enc(id)}/delegated`).then((r) => r.items),
      setDelegated: (id: string, preTrusted: string[]) => req<void>("PUT", `${a}/packages/${enc(id)}/delegated`, { preTrusted }),
    },
    jobs: {
      get: (id: string) => req<InstallJob>("GET", `${a}/jobs/${enc(id)}`),
      list: (q: { package?: string; cursor?: string; limit?: number } = {}) => req<Page<InstallJob>>("GET", `${a}/jobs${query(q)}`),
    },
    apps: {
      putSecret: (appId: string, name: string, value: string) => req<void>("PUT", `${a}/apps/${enc(appId)}/secrets/${enc(name)}`, { value }),
      logs: (appId: string, q: { limit?: number; after?: string; before?: string; type?: string; requestId?: string } = {}) => req<RootstockView>("GET", `${a}/apps/${enc(appId)}/logs${query(q)}`),
      metrics: (appId: string, q: { from?: number; to?: number; step?: string } = {}) => req<RootstockView>("GET", `${a}/apps/${enc(appId)}/metrics${query(q)}`),
      deployments: (appId: string) => req<RootstockView>("GET", `${a}/apps/${enc(appId)}/deployments`),
      usage: (appId: string) => req<RootstockView>("GET", `${a}/apps/${enc(appId)}/usage`),
    },
    audit: (q: AuditQuery = {}) => req<Page<AuditRecord>>("GET", `${a}/audit${query(q)}`),
    defaults: {
      list: () => req<{ items: PrefDefault[] }>("GET", `${a}/defaults`).then((r) => r.items),
      put: (key: string, value: unknown, role?: string) => req<void>("PUT", `${a}/defaults/${enc(key)}`, { role: role ?? null, value }),
      remove: (key: string, role?: string) => req<void>("DELETE", `${a}/defaults/${enc(key)}${query({ role })}`),
    },
    tenant: {
      get: () => req<AdminTenant>("GET", `${a}/tenant`),
      update: (change: { name?: string; logoUrl?: string | null; brandColor?: string | null; settings?: Partial<TenantSettings> }) => req<AdminTenant>("PATCH", `${a}/tenant`, change),
    },
  };
}

export type AdminApi = ReturnType<typeof adminApi>;
