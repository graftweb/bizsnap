import type { PermissionResult } from "@bizsnap/sdk";
import type { AppPermissions, Catalog, GrantRequest, Prefs, Session, ShellApi, TokenResponse } from "./types";
import { DEFAULT_PREFS } from "./types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly detail?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const PREFS_KEY = "bizsnap.prefs";

/** The host backend over HTTP: same origin, session cookie, JSON bodies (the backend's CSRF rule). */
export function httpApi(base = "/api"): ShellApi {
  const req = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const headers: Record<string, string> = { accept: "application/json" };
    const init: RequestInit = { method, credentials: "same-origin", headers };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
      headers["content-type"] = "application/json";
    }
    const res = await fetch(base + path, init);
    if (res.status === 204) return undefined as T;
    const json = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string; detail?: Record<string, unknown> } } | null;
    if (!res.ok) throw new ApiError(res.status, json?.error?.code ?? "HTTP_" + res.status, json?.error?.message ?? res.statusText, json?.error?.detail);
    return json as T;
  };
  const enc = encodeURIComponent;
  return {
    session: () => req<Session>("GET", "/auth/session").catch((e: unknown) => (e instanceof ApiError && e.status === 401 ? null : Promise.reject(e))),
    login: (login, password) => req<Session>("POST", "/auth/login", { login, password }),
    logout: () => req<void>("POST", "/auth/logout", {}),
    catalog: () => req<Catalog>("GET", "/catalog"),
    // Preferences belong to the platform app's /prefs; until the Shell reaches it, they stay in this browser.
    prefs: async () => ({ ...DEFAULT_PREFS, ...(JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Partial<Prefs>) }),
    savePrefs: async (prefs) => {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
      return prefs;
    },
    appPermissions: (appId) => req<AppPermissions>("GET", "/permissions?app=" + enc(appId)),
    checkPermissions: (app, permissions) => req<Record<string, boolean>>("POST", "/permissions/check", { app, permissions }),
    grant: (r: GrantRequest) => req<PermissionResult>("POST", "/permissions/grant", r),
    revoke: (appId, permissions) => req<void>("DELETE", "/permissions/" + enc(appId), permissions ? { permissions } : {}),
    myPermissions: () => req<{ items: AppPermissions[] }>("GET", "/me/permissions").then((r) => r.items),
    // Business audit goes to the platform app; until the Shell reaches it, entries are only logged.
    audit: async (entries) => {
      if (import.meta.env.DEV) console.info("bizsnap audit", entries);
    },
    rootstockToken: (r) => req<TokenResponse>("POST", "/rootstock-token", r),
  };
}
