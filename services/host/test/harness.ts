import { createApp, type AppOptions } from "../src/app.js";
import { HubCore, type Audience, type HubEvent } from "../src/hub/core.js";
import type { Env } from "../src/env.js";
import { createD1 } from "./d1.js";
import { createR2 } from "./r2.js";
import { createRootstockStub } from "./rootstock-stub.js";

export const ORIGIN = "http://localhost:8790";

/** Durable Object namespaces of the hub, on HubCore in this process. */
export function fakeHubs() {
  const cores = new Map<string, HubCore>();
  const core = (name: string) => {
    let c = cores.get(name);
    if (!c) cores.set(name, (c = new HubCore()));
    return c;
  };
  const ns = {
    idFromName: (name: string) => name,
    get: (name: string) => ({
      async fetch(request: Request) {
        const url = new URL(request.url);
        const stream = core(name).connect(url.searchParams.get("user")!, url.searchParams.get("session")!, request.headers.get("last-event-id") ?? undefined);
        return new Response(stream, { headers: { "content-type": "text/event-stream" } });
      },
      publish: async (events: HubEvent[]) => core(name).publish(events),
      disconnect: async (to: Audience) => core(name).disconnect(to),
    }),
  };
  return { ns: ns as unknown as DurableObjectNamespace, core };
}

export function createHarness(options: AppOptions = {}) {
  const rootstock = createRootstockStub();
  const hubs = fakeHubs();
  const env: Env = {
    DB: createD1(),
    PACKAGES: createR2(),
    TENANT_MODE: "header",
    DEFAULT_TENANT: "acme",
    ROOTSTOCK_URL: "https://rs.test",
    ISSUER_BASE: "https://host.test",
    PUBLIC_URL: ORIGIN,
    OPERATOR_KEY: "operator-key",
    ROOTSTOCK_OPERATOR_KEY: "rs-operator-key",
    KEY_ENCRYPTION_KEY: "k".repeat(40),
    ROOTSTOCK: rootstock.fetcher,
    HUB: hubs.ns,
  };
  const app = createApp(options);
  /** Background work (install jobs) of every request, to await in tests. */
  const pending: Promise<unknown>[] = [];
  const settle = async () => {
    while (pending.length) await pending.shift();
  };

  async function request(path: string, o: { method?: string; body?: unknown; raw?: Uint8Array; cookie?: string; origin?: string | null; headers?: Record<string, string> } = {}) {
    const headers = new Headers(o.headers);
    if (o.body !== undefined) headers.set("content-type", "application/json");
    if (o.raw !== undefined) headers.set("content-type", "application/octet-stream");
    if (o.cookie) headers.set("cookie", o.cookie);
    const method = o.method ?? (o.body !== undefined || o.raw !== undefined ? "POST" : "GET");
    if (o.origin !== null && method !== "GET") headers.set("origin", o.origin ?? ORIGIN);
    const res = await app.fetch(new Request(ORIGIN + path, { method, headers, ...(o.body !== undefined ? { body: JSON.stringify(o.body) } : o.raw !== undefined ? { body: o.raw as Uint8Array<ArrayBuffer> } : {}) }), env, { waitUntil: (p: Promise<unknown>) => pending.push(p), passThroughOnException() {}, props: {} } as unknown as ExecutionContext);
    const text = await res.text();
    let json: any;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = text;
    }
    return { status: res.status, json, headers: res.headers };
  }

  async function createTenant(id = "acme", password = "correct horse battery") {
    return request("/api/operator/tenants", { body: { id, name: "Acme", admin: { login: "root", name: "Root", password, mustChangePassword: false } }, headers: { authorization: "Bearer operator-key" }, origin: null });
  }

  async function login(loginName: string, password: string) {
    const r = await request("/api/auth/login", { body: { login: loginName, password } });
    const cookie = /bizsnap_session=([^;]+)/.exec(r.headers.get("set-cookie") ?? "")?.[0];
    return { ...r, cookie: cookie ?? "" };
  }

  async function installApp(app: { id: string; package?: string; scopes?: Record<string, { description?: string }>; delegate?: string[]; offline?: boolean; reasons?: Record<string, string> }) {
    await env.DB.prepare("INSERT INTO apps (tenant_id, app_id, package_id, scopes, delegate, reasons, offline, has_front_end, has_back_end) VALUES ('acme', ?, ?, ?, ?, ?, ?, 1, 1)")
      .bind(app.id, app.package ?? app.id, JSON.stringify(app.scopes ?? {}), JSON.stringify(app.delegate ?? []), JSON.stringify(app.reasons ?? {}), app.offline ? 1 : 0)
      .run();
  }

  return { env, app, rootstock, hubs, request, createTenant, login, installApp, settle };
}
