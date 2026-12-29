/*
 * Apps reach their Rootstock backends through the Shell: the host method rootstock.fetch, with the wire format of
 * @graftweb/rootstock-graft, so an app calls it with backend(app).fetch from @graftweb/rootstock-graft/app. The
 * calling app is Graft's ctx.caller; the host backend signs it into the token as azp. On top of what
 * rootstock-graft's own proxy does, a 403 that names permissions the user may allow (BIZSNAP_PERMISSION_REQUIRED from
 * a backend, Rootstock's E_CONSENT_REQUIRED or E_FORBIDDEN with detail.permissions from the gateway) goes through the
 * permission broker, and the request is sent again once when the user allowed something.
 */
import { APP_ID_PATTERN } from "@bizsnap/manifest";
import { deniedPermissions, requiredPermissions, type PermissionResult } from "@bizsnap/sdk";
import type { GraftHost } from "@graftweb/host";
import { GraftError, type CallContext } from "@graftweb/protocol";
import type { TokenResponse } from "../api/types";
import { parseServerTiming, type TimingStore } from "./timing";

/** The host method, as @graftweb/rootstock-graft names it. */
export const FETCH_METHOD = "rootstock.fetch";

export type WireBody = string | ArrayBuffer | ArrayBufferView | Blob | ReadableStream<Uint8Array> | null;

export interface FetchRequest {
  target?: string;
  method?: string;
  path: string;
  headers?: [string, string][];
  body?: WireBody;
}

export interface FetchResponse {
  status: number;
  statusText: string;
  headers: [string, string][];
  body: ReadableStream<Uint8Array> | null;
}

export interface TokenParams {
  /** The calling app; absent when the Shell calls a backend itself. */
  azp?: string;
  target: string;
  narrow?: string;
}

interface CachedToken {
  token: string;
  gateway: string;
  expiresAt: number;
}

/** Tokens from POST /api/rootstock-token, per (azp, target, narrow), until shortly before they expire. */
export class TokenCache {
  #cache = new Map<string, CachedToken>();
  #pending = new Map<string, Promise<CachedToken>>();
  #generation = 0;

  constructor(
    private readonly source: (p: TokenParams) => Promise<TokenResponse>,
    private readonly now: () => number = () => Date.now(),
  ) {}

  get(p: TokenParams, fresh = false): Promise<CachedToken> {
    const key = keyOf(p);
    const hit = this.#cache.get(key);
    if (!fresh && hit && hit.expiresAt > this.now()) return Promise.resolve(hit);
    const inflight = this.#pending.get(key);
    if (inflight && !fresh) return inflight;
    const generation = this.#generation;
    const next = this.source(p)
      .then((r) => {
        const ttl = Math.max(0, r.expires_in) * 1000;
        // Renewed before it expires: by 30 s, or half its life when that is shorter.
        const c: CachedToken = { token: r.access_token, gateway: r.gateway, expiresAt: this.now() + ttl - Math.min(30_000, ttl / 2) };
        if (generation === this.#generation) this.#cache.set(key, c);
        return c;
      })
      .catch((e: unknown) => {
        throw tokenError(e);
      })
      .finally(() => {
        if (this.#pending.get(key) === next) this.#pending.delete(key);
      });
    this.#pending.set(key, next);
    return next;
  }

  /** Drop the tokens of an app (as caller or as target), or all of them. */
  invalidate(appId?: string): void {
    this.#generation++;
    if (appId === undefined) {
      this.#cache.clear();
      this.#pending.clear();
      return;
    }
    for (const key of [...this.#cache.keys()]) {
      const [azp, target] = key.split("\n");
      if (azp === appId || target === appId) this.#cache.delete(key);
    }
    for (const key of [...this.#pending.keys()]) {
      const [azp, target] = key.split("\n");
      if (azp === appId || target === appId) this.#pending.delete(key);
    }
  }
}

function keyOf(p: TokenParams): string {
  return (p.azp ?? "") + "\n" + p.target + "\n" + (p.narrow ?? "");
}

function tokenError(e: unknown): GraftError {
  if (e instanceof GraftError) return e;
  const status = (e as { status?: unknown } | null)?.status;
  if (status === 401 || status === 403) return new GraftError("E_ACCESS_DENIED", (e as Error).message, { cause: e });
  return new GraftError("E_REMOTE", "the Shell could not get a Rootstock token: " + ((e as Error)?.message ?? String(e)), { cause: e });
}

export function isAppId(id: unknown): id is string {
  if (typeof id !== "string") return false;
  const draft = /^(.+)--draft-[1-9][0-9]{0,8}$/.exec(id);
  return APP_ID_PATTERN.test(draft ? draft[1]! : id);
}

/** The backend URL of a path, which must stay below the backend's root. */
export function backendUrl(gateway: string, target: string, path: unknown): string {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) {
    throw new GraftError("E_ACCESS_DENIED", 'path must start with a single "/"');
  }
  const root = new URL(gateway.replace(/\/+$/, "") + "/" + target + "/");
  const url = new URL(root.href + path.slice(1));
  if (url.origin !== root.origin || !(url.pathname + "/").startsWith(root.pathname)) throw new GraftError("E_ACCESS_DENIED", "path must stay within the backend");
  return url.href;
}

/** Headers an app may not set: credentials, hop-by-hop, and what the platform reserves. */
const BLOCKED = new Set(["authorization", "cookie", "host", "connection", "content-length", "transfer-encoding", "keep-alive", "upgrade", "te", "trailer", "proxy-authorization", "graft-app-version"]);
const RESERVED_PREFIXES = ["rootstock-", "proxy-", "sec-"];
const METHOD = /^[A-Za-z]{1,16}$/;
/** The largest error body read to look for BIZSNAP_PERMISSION_REQUIRED. */
const MAX_ERROR_BODY = 64 * 1024;

export interface BackendProxyOptions {
  tokens: TokenCache;
  /** Asks the user for permissions a backend said it needs (the permission broker). */
  request(appId: string, permissions: string[]): Promise<PermissionResult>;
  /** Keeps the Server-Timing of each answer, for the diagnostics page. The header itself reaches the app as it is. */
  timing?: TimingStore;
  /** Largest request body, in bytes. Default 32 MiB. Bodies are buffered, so that a request can be sent again. */
  maxUploadBytes?: number;
  fetch?: typeof fetch;
}

/** Registers rootstock.fetch on the host. */
export function exposeBackendProxy(host: Pick<GraftHost, "expose">, o: BackendProxyOptions): () => void {
  const doFetch = o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const maxUpload = o.maxUploadBytes ?? 32 * 1024 * 1024;

  const impl = async (ctx: CallContext, req: FetchRequest | undefined): Promise<FetchResponse> => {
    if (ctx.caller.kind !== "app") throw new GraftError("E_ACCESS_DENIED", "only apps call " + FETCH_METHOD);
    const azp = ctx.caller.appId;
    if (!req || typeof req !== "object") throw new GraftError("E_ACCESS_DENIED", FETCH_METHOD + " takes { target?, method?, path, headers?, body? }");
    const target = req.target ?? azp;
    if (!isAppId(target)) throw new GraftError("E_ACCESS_DENIED", "target must be an app id");
    const method = (typeof req.method === "string" ? req.method : "GET").toUpperCase();
    if (!METHOD.test(method) || method === "CONNECT" || method === "TRACE") throw new GraftError("E_ACCESS_DENIED", "method " + method + " is not allowed");
    if (typeof req.path !== "string") throw new GraftError("E_ACCESS_DENIED", 'path must start with a single "/"');

    const headers = new Headers();
    for (const pair of Array.isArray(req.headers) ? req.headers : []) {
      if (!Array.isArray(pair) || typeof pair[0] !== "string" || typeof pair[1] !== "string") continue;
      const name = pair[0].toLowerCase();
      if (BLOCKED.has(name) || RESERVED_PREFIXES.some((p) => name.startsWith(p))) continue;
      try {
        headers.append(name, pair[1]);
      } catch {
        // Not a valid header: dropped.
      }
    }
    if (ctx.callerVersion) headers.set("graft-app-version", ctx.callerVersion);
    const body = method === "GET" || method === "HEAD" ? undefined : await buffered(req.body, maxUpload);

    const send = async (fresh: boolean): Promise<Response> => {
      const t = await o.tokens.get({ azp, target }, fresh);
      const url = backendUrl(t.gateway, target, req.path);
      headers.set("authorization", "Bearer " + t.token);
      const init: RequestInit = { method, headers, signal: ctx.signal, redirect: "manual", credentials: "omit" };
      if (body !== undefined) init.body = body as BodyInit;
      try {
        const res = await doFetch(url, init);
        const timing = res.headers.get("server-timing");
        if (timing && o.timing) o.timing.add({ at: Date.now(), caller: azp, target, method, path: req.path.split("?")[0]!, status: res.status, entries: parseServerTiming(timing) });
        return res;
      } catch (e) {
        if (ctx.signal.aborted) throw new GraftError("E_ABORTED", "the call was aborted");
        throw new GraftError("E_REMOTE", "the gateway is unreachable: " + ((e as Error)?.message ?? String(e)), { cause: e });
      }
    };

    let res = await send(false);
    // An expired or revoked token: a new one, once.
    if (res.status === 401) {
      await res.body?.cancel();
      res = await send(true);
    }
    if (res.status === 403) {
      const text = await errorText(res);
      if (text === undefined) return wire(res, method);
      const body = safeJson(text);
      const wanted = requiredPermissions(body) ?? deniedPermissions(body);
      if (wanted && wanted.length > 0) {
        const r = await Promise.resolve()
          .then(() => o.request(azp, wanted))
          .catch(() => undefined);
        if (r && r.granted.length > 0) {
          o.tokens.invalidate(azp);
          return wire(await send(true), method);
        }
      }
      return { status: res.status, statusText: res.statusText, headers: [...res.headers], body: new Response(text).body };
    }
    return wire(res, method);
  };

  return host.expose(FETCH_METHOD, impl, {
    context: "first",
    description:
      "Call the app's backend on Rootstock (or another app's, with target). Returns { status, statusText, headers, body }; the body streams. The Shell vouches for the calling app and asks the user for permissions a backend says it needs. Apps use backend(app).fetch from @graftweb/rootstock-graft/app.",
  });
}

function wire(res: Response, method: string): FetchResponse {
  const nullBody = method === "HEAD" || [101, 204, 205, 304].includes(res.status);
  return { status: res.status, statusText: res.statusText, headers: [...res.headers], body: nullBody ? null : res.body };
}

/** A JSON error body small enough to read, or undefined (the response is then passed on as it is). */
async function errorText(res: Response): Promise<string | undefined> {
  if (!/json/i.test(res.headers.get("content-type") ?? "")) return undefined;
  const length = Number(res.headers.get("content-length") ?? "0");
  if (length > MAX_ERROR_BODY) return undefined;
  const text = await res.text();
  return text.length > MAX_ERROR_BODY ? text.slice(0, MAX_ERROR_BODY) : text;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function buffered(body: WireBody | undefined, max: number): Promise<WireBody | undefined> {
  if (body === undefined || body === null) return undefined;
  if (typeof body === "string" || body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
    const size = typeof body === "string" ? new TextEncoder().encode(body).byteLength : body.byteLength;
    if (size > max) throw tooLarge(max);
    return body;
  }
  if (body instanceof Blob) {
    if (body.size > max) throw tooLarge(max);
    return body;
  }
  if (body instanceof ReadableStream) {
    const reader = body.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel();
        throw tooLarge(max);
      }
      parts.push(value);
    }
    return new Blob(parts as BlobPart[]);
  }
  throw new GraftError("E_ACCESS_DENIED", "body must be a string, binary data, a Blob or a stream");
}

function tooLarge(max: number): GraftError {
  return new GraftError("E_MESSAGE_TOO_LARGE", "the request body is over " + max + " bytes");
}

export interface Backend {
  fetch(path: string, init?: RequestInit): Promise<Response>;
}

/**
 * A backend the Shell calls itself: without azp for the Shell's own data (preferences), with the app's id when the
 * Shell acts for an app (the audit entries it reported).
 */
export function shellBackend(tokens: TokenCache, p: { target: string; azp?: string }, doFetch: typeof fetch = (...a) => fetch(...a)): Backend {
  const target = p.target;
  return {
    async fetch(path: string, init: RequestInit = {}): Promise<Response> {
      const send = async (fresh: boolean) => {
        const t = await tokens.get(p, fresh);
        const headers = new Headers(init.headers);
        headers.set("authorization", "Bearer " + t.token);
        return doFetch(backendUrl(t.gateway, target, path), { ...init, headers, credentials: "omit" });
      };
      const res = await send(false);
      if (res.status !== 401) return res;
      await res.body?.cancel();
      return send(true);
    },
  };
}
