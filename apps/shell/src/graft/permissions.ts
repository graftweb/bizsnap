import type { Localized } from "@bizsnap/manifest";
import { covers, type PermissionChange, type PermissionResult } from "@bizsnap/sdk";
import type { AppPermissions, GrantRequest } from "../api/types";

export interface PermissionPrompt {
  appId: string;
  /** Permissions to ask for, with the reason the package gives for each. */
  permissions: { name: string; reason?: string }[];
  /** What the app says it needs them for: the app's own words, shown as such. */
  reason?: string;
}

export type PromptAnswer = "allow" | "deny" | "deny-always";

export interface BrokerDeps {
  appPermissions(appId: string): Promise<AppPermissions>;
  grant(req: GrantRequest): Promise<PermissionResult>;
  /** Shows the Shell's permission dialog. The broker never shows two at once. */
  prompt(p: PermissionPrompt): Promise<PromptAnswer>;
  /** An app's permissions changed: tell it, and drop its cached tokens. */
  changed(appId: string, change: PermissionChange): void;
  /** A package's text in the user's language. */
  text(value: Localized): string;
  now?: () => number;
}

const MAX_ASK = 32;
const CACHE_TTL_MS = 60_000;
/** After a refusal, the same permission is not asked for again for this long (the backend keeps the same rule). */
export const DENY_COOLDOWN_MS = 10 * 60_000;

/**
 * Decides an app's requests for delegated permissions. What the user has already (trusted by the administrator, or
 * allowed before) is granted silently; the rest is asked for in a dialog only the Shell draws. An app can only get
 * what its package requests and the user's roles allow; it is not asked again right after a refusal, nor after
 * "deny always".
 */
export class PermissionBroker {
  #cache = new Map<string, { at: number; info: Promise<AppPermissions> }>();
  #cooling = new Map<string, number>();
  #queue: Promise<unknown> = Promise.resolve();
  #inflight = new Map<string, Promise<PermissionResult>>();
  #now: () => number;

  constructor(private readonly deps: BrokerDeps) {
    this.#now = deps.now ?? (() => Date.now());
  }

  /** Drop what is cached for an app (or for every app): after a change elsewhere, or a new session. */
  invalidate(appId?: string): void {
    if (appId === undefined) {
      this.#cache.clear();
      this.#cooling.clear();
    } else this.#cache.delete(appId);
  }

  async check(appId: string, permissions: unknown): Promise<Record<string, boolean>> {
    const wanted = names(permissions);
    const info = await this.#info(appId);
    return Object.fromEntries(wanted.map((p) => [p, info.granted.some((g) => covers(g, p))]));
  }

  request(appId: string, permissions: unknown, reason?: unknown): Promise<PermissionResult> {
    const wanted = names(permissions);
    // The same request while one is open (a double click, a retry loop) waits for that one.
    const key = appId + "\n" + [...wanted].sort().join(" ");
    const open = this.#inflight.get(key);
    if (open) return open;
    const run = this.#request(appId, wanted, reason).finally(() => this.#inflight.delete(key));
    this.#inflight.set(key, run);
    return run;
  }

  async #request(appId: string, wanted: string[], reason: unknown): Promise<PermissionResult> {
    const info = await this.#info(appId);
    const granted = wanted.filter((p) => info.granted.some((g) => covers(g, p)));
    const missing = wanted.filter((p) => !granted.includes(p));
    if (missing.length === 0) return { granted, denied: [] };

    const requested = new Map(info.requested.map((r) => [r.permission, r.reason]));
    const askable = missing.filter(
      (p) => requested.has(p) && !info.unavailable.includes(p) && !info.denied.includes(p) && !this.#isCooling(appId, p),
    );
    const refused = missing.filter((p) => !askable.includes(p));
    if (askable.length === 0) return { granted, denied: refused };

    const answer = await this.#serial(() => {
      const prompt: PermissionPrompt = {
        appId,
        permissions: askable.map((name) => {
          const r = requested.get(name);
          return r === undefined ? { name } : { name, reason: this.deps.text(r) };
        }),
      };
      if (typeof reason === "string" && reason.trim()) prompt.reason = reason.trim().slice(0, 300);
      return this.deps.prompt(prompt);
    });
    this.#cache.delete(appId);
    if (answer !== "allow") {
      for (const p of askable) this.#cooling.set(appId + " " + p, this.#now());
      await this.deps.grant({ app: appId, allow: [], deny: askable, remember: answer === "deny-always" }).catch(() => undefined);
      return { granted, denied: [...refused, ...askable] };
    }
    const r = await this.deps.grant({ app: appId, allow: askable });
    if (r.granted.length > 0) this.deps.changed(appId, { granted: r.granted, revoked: [] });
    return { granted: [...granted, ...r.granted], denied: [...refused, ...askable.filter((p) => !r.granted.includes(p))] };
  }

  #info(appId: string): Promise<AppPermissions> {
    const hit = this.#cache.get(appId);
    if (hit && this.#now() - hit.at < CACHE_TTL_MS) return hit.info;
    const info = this.deps.appPermissions(appId);
    this.#cache.set(appId, { at: this.#now(), info });
    info.catch(() => this.#cache.delete(appId));
    return info;
  }

  #isCooling(appId: string, p: string): boolean {
    const at = this.#cooling.get(appId + " " + p);
    return at !== undefined && this.#now() - at < DENY_COOLDOWN_MS;
  }

  #serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(fn, fn);
    this.#queue = run.catch(() => undefined);
    return run;
  }
}

/** Permission names from an app: strings, deduplicated, at most 32. */
function names(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_ASK || !value.every((p) => typeof p === "string" && p.length > 0 && p.length <= 256)) {
    throw new TypeError("permissions must be a list of 1 to " + MAX_ASK + " permission names");
  }
  return [...new Set(value as string[])];
}
