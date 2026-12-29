/*
 * What the Shell keeps in the platform app (bizsnap.platform): the user's preferences (GET /prefs, PUT /prefs/{key})
 * the user's inbox (GET /inbox, POST /inbox/read, DELETE /inbox/{id}) and the business audit entries apps report
 * from their front ends (POST /audit).
 */
import type { Backend } from "../graft/backend";
import { DEFAULT_PREFS, type DashboardItem, type InboxPage, type PrefKey, type Prefs, type ShellAuditEntry, type ThemePreference } from "./types";

export const PLATFORM_APP = "bizsnap.platform";

interface PrefRecord {
  key: string;
  value: unknown;
  revision: number;
  updatedAt?: string;
}

/** The preference keys the Shell uses, and what each holds. */
interface PrefValues {
  theme: ThemePreference;
  locale: string | null;
  sidebar: { pinned: string[]; collapsed?: boolean };
  dashboard: { items: DashboardItem[] };
  appearance: { density?: "comfortable" | "compact"; fontScale?: number };
}
const KEYS: PrefKey[] = ["theme", "locale", "sidebar", "dashboard", "appearance"];

export class PlatformError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "PlatformError";
  }
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new PlatformError(res.status, body?.error?.message ?? res.statusText ?? "HTTP " + res.status);
  }
  return (await res.json()) as T;
}

function toValues(p: Prefs): PrefValues {
  return {
    theme: p.theme,
    locale: p.locale ?? null,
    sidebar: { pinned: p.pinned, ...(p.sidebarCollapsed !== undefined ? { collapsed: p.sidebarCollapsed } : {}) },
    dashboard: { items: p.dashboard ?? [] },
    appearance: { ...(p.density ? { density: p.density } : {}), ...(p.fontScale !== undefined ? { fontScale: p.fontScale } : {}) },
  };
}

/** Preferences from stored values; anything malformed is left at its default. */
export function prefsFrom(values: Partial<Record<string, unknown>>): Prefs {
  const out: Prefs = { ...DEFAULT_PREFS, pinned: [] };
  const theme = values.theme;
  if (theme === "light" || theme === "dark" || theme === "system") out.theme = theme;
  if (typeof values.locale === "string" && values.locale) out.locale = values.locale;
  const sidebar = values.sidebar as Partial<PrefValues["sidebar"]> | undefined;
  if (sidebar && typeof sidebar === "object") {
    if (Array.isArray(sidebar.pinned)) out.pinned = sidebar.pinned.filter((k): k is string => typeof k === "string");
    if (typeof sidebar.collapsed === "boolean") out.sidebarCollapsed = sidebar.collapsed;
  }
  const dashboard = values.dashboard as Partial<PrefValues["dashboard"]> | undefined;
  if (dashboard && typeof dashboard === "object" && Array.isArray(dashboard.items)) out.dashboard = dashboard.items as DashboardItem[];
  const appearance = values.appearance as Partial<PrefValues["appearance"]> | undefined;
  if (appearance && typeof appearance === "object") {
    if (appearance.density === "comfortable" || appearance.density === "compact") out.density = appearance.density;
    if (typeof appearance.fontScale === "number" && appearance.fontScale >= 0.85 && appearance.fontScale <= 1.25) out.fontScale = appearance.fontScale;
  }
  return out;
}

/** The keys an administrator can set defaults of. */
const DEFAULTED = ["sidebar", "dashboard", "theme"] as const;

/** The user's preferences in the platform app. Only keys that changed are written. */
export class PlatformPrefs {
  #revisions = new Map<string, number>();
  #saved = new Map<string, string>();

  constructor(private readonly backend: Backend) {}

  async load(): Promise<Prefs> {
    // The defaults are asked for with the user's own values, not after them: one round trip at start.
    const defaultsOf = new Map(
      DEFAULTED.map((key) => [
        key,
        this.backend
          .fetch("/prefs/defaults?key=" + key)
          .then((r) => json<{ items: { role?: string | null; value: unknown }[] }>(r))
          .catch(() => undefined),
      ]),
    );
    const { items } = await json<{ items: PrefRecord[] }>(await this.backend.fetch("/prefs"));
    const values: Record<string, unknown> = {};
    for (const r of items) {
      if (!KEYS.includes(r.key as PrefKey)) continue;
      values[r.key] = r.value;
      this.#revisions.set(r.key, r.revision);
      this.#saved.set(r.key, JSON.stringify(r.value));
    }
    // What the administrator set up for the user's roles (else the tenant), where the user has nothing of their
    // own: remembered as saved, so that it is only written once the user changes it.
    for (const key of DEFAULTED) {
      if (key in values) continue;
      this.#saved.delete(key);
      const d = await defaultsOf.get(key);
      const item = d?.items.find((i) => i.role) ?? d?.items.find((i) => !i.role);
      if (item) {
        values[key] = item.value;
        this.#saved.set(key, JSON.stringify(toValues(prefsFrom({ [key]: item.value }))[key]));
      }
    }
    // Keys with no value anywhere are remembered as their defaults: written once the user changes them, so that
    // defaults published later still reach the user until then.
    const defaults = toValues(prefsFrom({}));
    for (const key of KEYS) if (!(key in values)) this.#saved.set(key, JSON.stringify(defaults[key]));
    return prefsFrom(values);
  }

  async save(prefs: Prefs): Promise<Prefs> {
    const values = toValues(prefs);
    for (const key of KEYS) {
      const body = JSON.stringify(values[key]);
      if (this.#saved.get(key) === body) continue;
      await this.#put(key, values[key], body);
    }
    return prefs;
  }

  /** Drops the user's own values of these keys. */
  async reset(keys: PrefKey[]): Promise<void> {
    for (const key of keys) {
      await done(await this.backend.fetch("/prefs/" + key, { method: "DELETE" }));
      this.#revisions.delete(key);
      this.#saved.delete(key);
    }
  }

  async #put(key: string, value: unknown, body: string): Promise<void> {
    const send = () => {
      const rev = this.#revisions.get(key);
      return this.backend.fetch("/prefs/" + key, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(rev === undefined ? { value } : { value, revision: rev }),
      });
    };
    let res = await send();
    if (res.status === 409) {
      // Another session wrote it: the user's latest choice wins, on top of that revision.
      await res.body?.cancel();
      const { items } = await json<{ items: PrefRecord[] }>(await this.backend.fetch("/prefs"));
      const current = items.find((r) => r.key === key);
      if (current) this.#revisions.set(key, current.revision);
      else this.#revisions.delete(key);
      res = await send();
    }
    const rec = await json<PrefRecord>(res);
    this.#revisions.set(key, rec.revision);
    this.#saved.set(key, body);
  }
}

async function done(res: Response): Promise<void> {
  await res.body?.cancel();
  if (!res.ok && res.status !== 404) throw new PlatformError(res.status, "HTTP " + res.status);
}

/** The user's notifications in the platform app. */
export class PlatformInbox {
  constructor(private readonly backend: Backend) {}

  async list(opts: { unread?: boolean; limit?: number; cursor?: string } = {}): Promise<InboxPage> {
    const q = new URLSearchParams();
    if (opts.unread) q.set("unread", "1");
    if (opts.limit) q.set("limit", String(opts.limit));
    if (opts.cursor) q.set("cursor", opts.cursor);
    const qs = q.toString();
    return json<InboxPage>(await this.backend.fetch("/inbox" + (qs ? "?" + qs : "")));
  }

  async markRead(ids: string[] | "all"): Promise<void> {
    if (ids !== "all" && ids.length === 0) return;
    const body = ids === "all" ? { all: true } : { ids };
    await done(await this.backend.fetch("/inbox/read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  }

  async remove(id: string): Promise<void> {
    await done(await this.backend.fetch("/inbox/" + encodeURIComponent(id), { method: "DELETE" }));
  }
}

/**
 * Sends audit entries to the platform app, each with a token for the app that reported it (the platform takes the
 * app from the token, not from the entry). Entries the platform refuses (4xx) are dropped; returns those to send
 * again (a backend error, the gateway out of reach).
 */
export async function sendAudit(backendFor: (appId: string) => Backend, entries: ShellAuditEntry[]): Promise<ShellAuditEntry[]> {
  const failed: ShellAuditEntry[] = [];
  for (const e of entries) {
    const body: Record<string, unknown> = { action: e.action };
    if (e.target) body.target = e.target;
    if (e.data) body.data = e.data;
    try {
      const res = await backendFor(e.appId).fetch("/audit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      await res.body?.cancel();
      if (res.status >= 500) failed.push(e);
      else if (!res.ok) console.warn("bizsnap: the platform refused an audit entry of " + e.appId, res.status);
    } catch {
      failed.push(e);
    }
  }
  return failed;
}
