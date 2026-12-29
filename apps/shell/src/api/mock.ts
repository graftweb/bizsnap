/*
 * A host backend in the browser, for development and the end-to-end tests: two local accounts, the example
 * packages the dev server serves (dev/packages), preferences and permission choices in localStorage.
 */
import type { PermissionResult, UserInfo } from "@bizsnap/sdk";
import { covers } from "@bizsnap/sdk";
import { ApiError } from "./http";
import type { AppPermissions, Catalog, CatalogPackage, Localized, Prefs, Session, ShellApi, ShellEvent } from "./types";
import { DEFAULT_PREFS } from "./types";

interface MockAccount {
  password: string;
  admin: boolean;
  mustChangePassword?: boolean;
  user: UserInfo;
}

const TENANT = { id: "dev", name: "BizSnap Dev" };
const ACCOUNTS: Record<string, MockAccount> = {
  admin: {
    password: "admin",
    admin: true,
    user: { id: "u-admin", name: "Admin", email: "admin@example.com", locale: "zh-CN", timeZone: "Asia/Shanghai", roles: ["admin"], tenant: TENANT },
  },
  demo: {
    password: "demo",
    admin: false,
    user: { id: "u-demo", name: "Demo User", email: "demo@example.com", locale: "zh-CN", timeZone: "Asia/Shanghai", roles: ["member"], tenant: TENANT },
  },
  newbie: {
    password: "newbie",
    admin: false,
    mustChangePassword: true,
    user: { id: "u-newbie", name: "New User", locale: "zh-CN", timeZone: "Asia/Shanghai", roles: ["member"], tenant: TENANT },
  },
};

/** The dev catalog carries each package's delegated permissions, which the real backend keeps to itself. */
type DevPackage = CatalogPackage & { delegated?: Record<string, { reason: Localized }> };

interface Choices {
  consented: { permission: string; at: string }[];
  denied: string[];
}

const SESSION_KEY = "bizsnap.mock.session";
const PASSWORD_KEY = "bizsnap.mock.password.";

/** Pushed events of the simulated backend; the end-to-end tests push their own through window.__bizsnapMock. */
const listeners = new Set<(e: ShellEvent) => void>();
function push(e: ShellEvent): void {
  for (const l of listeners) l(e);
}
if (import.meta.env.DEV) (globalThis as { __bizsnapMock?: unknown }).__bizsnapMock = { push };

export function mockApi(catalogUrl = "/__dev/catalog.json"): ShellApi {
  const store = {
    get<T>(key: string, fallback: T): T {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    },
    set(key: string, value: unknown) {
      localStorage.setItem(key, JSON.stringify(value));
    },
  };
  const current = (): MockAccount => {
    const login = sessionStorage.getItem(SESSION_KEY);
    const acc = login ? ACCOUNTS[login] : undefined;
    if (!acc) throw new ApiError(401, "E_UNAUTHENTICATED", "not signed in");
    return acc;
  };
  const session = (acc: MockAccount): Session => ({
    user: acc.user,
    tenant: TENANT,
    admin: acc.admin,
    mustChangePassword: acc.mustChangePassword === true && !sessionStorage.getItem(PASSWORD_KEY + acc.user.id),
    expiresAt: new Date(Date.now() + 7 * 864e5).toISOString(),
  });
  let catalog: Promise<DevPackage[]> | undefined;
  const packages = () => (catalog ??= fetch(catalogUrl).then((r) => r.json() as Promise<{ packages: DevPackage[] }>).then((c) => c.packages));
  const choicesKey = (appId: string) => "bizsnap.mock.perm." + current().user.id + "." + appId;
  const info = async (appId: string): Promise<AppPermissions> => {
    const pkg = (await packages()).find((p) => p.apps.some((a) => a.appId === appId));
    const requested = Object.entries(pkg?.delegated ?? {}).map(([permission, d]) => ({ permission, reason: d.reason }));
    const c = store.get<Choices>(choicesKey(appId), { consented: [], denied: [] });
    return {
      app: appId,
      requested,
      granted: c.consented.map((x) => x.permission),
      preTrusted: [],
      consented: c.consented,
      denied: c.denied,
      unavailable: [],
    };
  };

  return {
    async session() {
      try {
        return session(current());
      } catch {
        return null;
      }
    },
    async login(login, password) {
      const acc = ACCOUNTS[login.toLowerCase()];
      if (!acc || acc.password !== password) throw new ApiError(401, "E_UNAUTHENTICATED", "wrong login or password");
      sessionStorage.setItem(SESSION_KEY, login.toLowerCase());
      return session(acc);
    },
    async logout() {
      sessionStorage.removeItem(SESSION_KEY);
    },
    async changePassword(currentPassword, next) {
      const acc = current();
      if (currentPassword !== acc.password) throw new ApiError(401, "E_UNAUTHENTICATED", "wrong password");
      if (next.length < 10) throw new ApiError(400, "E_INVALID", "the new password needs at least 10 characters");
      sessionStorage.setItem(PASSWORD_KEY + acc.user.id, "1");
    },
    events(on) {
      listeners.add(on);
      return () => listeners.delete(on);
    },
    async catalog(): Promise<Catalog> {
      current();
      catalog = undefined;
      const r = (await (await fetch(catalogUrl)).json()) as Catalog;
      return r;
    },
    async prefs() {
      return { ...DEFAULT_PREFS, ...store.get<Partial<Prefs>>("bizsnap.mock.prefs." + current().user.id, {}) };
    },
    async savePrefs(prefs) {
      store.set("bizsnap.mock.prefs." + current().user.id, prefs);
      return prefs;
    },
    appPermissions: info,
    async checkPermissions(appId, permissions) {
      const i = await info(appId);
      return Object.fromEntries(permissions.map((p) => [p, i.granted.some((g) => covers(g, p))]));
    },
    async grant({ app, allow, deny = [], remember }): Promise<PermissionResult> {
      const i = await info(app);
      const ok = allow.filter((p) => i.requested.some((r) => r.permission === p));
      const c = store.get<Choices>(choicesKey(app), { consented: [], denied: [] });
      const at = new Date().toISOString();
      c.consented = [...c.consented.filter((x) => !ok.includes(x.permission)), ...ok.map((permission) => ({ permission, at }))];
      if (remember) c.denied = [...new Set([...c.denied, ...deny])];
      store.set(choicesKey(app), c);
      if (ok.length > 0) setTimeout(() => push({ type: "permissions.changed", data: { app, granted: ok, revoked: [] } }), 50);
      return { granted: ok, denied: [...deny, ...allow.filter((p) => !ok.includes(p))] };
    },
    async revoke(appId, permissions) {
      const c = store.get<Choices>(choicesKey(appId), { consented: [], denied: [] });
      const revoked = permissions ?? c.consented.map((x) => x.permission);
      setTimeout(() => push({ type: "permissions.changed", data: { app: appId, granted: [], revoked } }), 50);
      if (permissions) c.consented = c.consented.filter((x) => !permissions.includes(x.permission));
      else store.set(choicesKey(appId), { consented: [], denied: [] });
      if (permissions) store.set(choicesKey(appId), c);
    },
    async myPermissions() {
      const out: AppPermissions[] = [];
      for (const pkg of await packages()) for (const a of pkg.apps) {
        const i = await info(a.appId);
        if (i.consented.length || i.denied.length) out.push(i);
      }
      return out;
    },
    async audit(entries) {
      const all = store.get<unknown[]>("bizsnap.mock.audit", []);
      store.set("bizsnap.mock.audit", [...all, ...entries].slice(-500));
    },
    // The dev server's stand-in gateway (dev/gateway.ts) reads this token as it is: what the app may do, in clear.
    async rootstockToken({ azp, target }) {
      current();
      const granted = azp ? (await info(azp)).granted : [];
      const claims = { sub: current().user.id, azp: azp ?? null, target, granted };
      return { access_token: btoa(JSON.stringify(claims)), expires_in: 120, scope: granted.join(" "), gateway: location.origin + "/__dev/gateway/" + TENANT.id };
    },
  };
}
