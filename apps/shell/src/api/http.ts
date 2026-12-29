import type { PermissionResult, UserInfo } from "@bizsnap/sdk";
import { shellBackend, TokenCache, type Backend } from "../graft/backend";
import { eventStream } from "./events";
import { PLATFORM_APP, PlatformInbox, PlatformPrefs, sendAudit } from "./platform";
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

const HINT_KEY = "bizsnap.signedIn";

/** Whether this browser had a session the last time (the cookie itself is HttpOnly); sets it when given. */
function hint(on?: boolean): boolean {
  try {
    if (on === true) localStorage.setItem(HINT_KEY, "1");
    else if (on === false) localStorage.removeItem(HINT_KEY);
    return localStorage.getItem(HINT_KEY) === "1";
  } catch {
    return false;
  }
}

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
  const rootstockToken = (r: { azp?: string; target: string; narrow?: string }) => req<TokenResponse>("POST", "/rootstock-token", r);
  // The Shell's own tokens: for the platform app, without azp, or with the app an audit entry came from.
  const tokens = new TokenCache(rootstockToken);
  const platformBackend = shellBackend(tokens, { target: PLATFORM_APP });
  const platform = new PlatformPrefs(platformBackend);
  const inbox = new PlatformInbox(platformBackend);
  const auditBackends = new Map<string, Backend>();

  // Preferences live in the platform app. Where it cannot be reached (not deployed yet, the gateway down), they
  // stay in this browser, so that the Shell keeps working.
  let user = "";
  const localKey = () => "bizsnap.prefs." + user;
  const local = {
    load: (): Prefs => ({ ...DEFAULT_PREFS, ...(JSON.parse(localStorage.getItem(localKey()) ?? "{}") as Partial<Prefs>) }),
    save: (p: Prefs) => localStorage.setItem(localKey(), JSON.stringify(p)),
  };
  let usePlatform = true;
  const signedIn = (s: Session) => {
    user = s.user.id;
    hint(true);
    return s;
  };
  // Signed in the last time in this browser: the catalog and the platform's token are asked for together with the
  // session, not after it (a round trip less at start). What a session that is not one gets is dropped.
  let early: Promise<Catalog> | undefined;

  return {
    session: () => {
      if (hint()) {
        early = req<Catalog>("GET", "/catalog");
        early.catch(() => {});
        tokens.get({ target: PLATFORM_APP }).catch(() => {});
      }
      return req<Session>("GET", "/auth/session").then(
        (s) => {
          if (s.mustChangePassword) early = undefined;
          return signedIn(s);
        },
        (e: unknown) => {
          early = undefined;
          if (!(e instanceof ApiError && e.status === 401)) return Promise.reject(e);
          hint(false);
          return null;
        },
      );
    },
    login: (login, password) => {
      early = undefined;
      return req<Session>("POST", "/auth/login", { login, password }).then(signedIn);
    },
    logout: () => {
      tokens.invalidate();
      auditBackends.clear();
      hint(false);
      return req<void>("POST", "/auth/logout", {});
    },
    changePassword: (current, next) => req<void>("POST", "/auth/password", { current, next }),
    updateMe: (patch) => req<UserInfo>("PATCH", "/me", patch),
    catalog: () => {
      const c = early;
      early = undefined;
      return c ?? req<Catalog>("GET", "/catalog");
    },
    prefs: async () => {
      try {
        const p = await platform.load();
        usePlatform = true;
        return p;
      } catch (e) {
        console.warn("bizsnap: preferences stay in this browser, the platform app is out of reach", e);
        usePlatform = false;
        return local.load();
      }
    },
    savePrefs: async (prefs) => {
      local.save(prefs);
      if (usePlatform) await platform.save(prefs);
      return prefs;
    },
    resetPrefs: async (keys) => {
      const p = local.load();
      if (keys.includes("dashboard")) delete p.dashboard;
      if (keys.includes("sidebar")) {
        p.pinned = [];
        delete p.sidebarCollapsed;
      }
      local.save(p);
      if (usePlatform) await platform.reset(keys);
    },
    appPermissions: (appId) => req<AppPermissions>("GET", "/permissions?app=" + enc(appId)),
    checkPermissions: (app, permissions) => req<Record<string, boolean>>("POST", "/permissions/check", { app, permissions }),
    grant: (r: GrantRequest) => req<PermissionResult>("POST", "/permissions/grant", r),
    revoke: (appId, permissions) => req<void>("DELETE", "/permissions/" + enc(appId), permissions ? { permissions } : {}),
    myPermissions: () => req<{ items: AppPermissions[] }>("GET", "/me/permissions").then((r) => r.items),
    audit: (entries) =>
      sendAudit((appId) => {
        let b = auditBackends.get(appId);
        if (!b) auditBackends.set(appId, (b = shellBackend(tokens, { azp: appId, target: PLATFORM_APP })));
        return b;
      }, entries),
    inbox: (opts) => inbox.list(opts),
    markRead: (ids) => inbox.markRead(ids),
    deleteNotification: (id) => inbox.remove(id),
    events: (on) =>
      eventStream(base + "/events", (e) => {
        if (e.type === "permissions.changed") tokens.invalidate(e.data.app);
        on(e);
      }),
    rootstockToken,
  };
}
