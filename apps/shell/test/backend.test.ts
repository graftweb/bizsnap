import { describe, expect, it, vi } from "vitest";
import type { TokenResponse } from "../src/api/types";
import { backendUrl, exposeBackendProxy, FETCH_METHOD, shellBackend, TokenCache, type FetchRequest, type FetchResponse } from "../src/graft/backend";
import { TimingStore } from "../src/graft/timing";

const token = (n: number, expires_in = 120): TokenResponse => ({ access_token: "t" + n, expires_in, scope: "", gateway: "https://rs.example/acme" });

describe("TokenCache", () => {
  it("caches per (azp, target) until shortly before expiry, and shares a request in flight", async () => {
    let now = 0;
    let n = 0;
    const source = vi.fn(async () => token(++n));
    const c = new TokenCache(source, () => now);
    const [a, b] = await Promise.all([c.get({ azp: "a.web", target: "a.web" }), c.get({ azp: "a.web", target: "a.web" })]);
    expect(a.token).toBe("t1");
    expect(b.token).toBe("t1");
    expect((await c.get({ azp: "b.web", target: "a.web" })).token).toBe("t2");
    now = 89_000;
    expect((await c.get({ azp: "a.web", target: "a.web" })).token).toBe("t1");
    now = 91_000;
    expect((await c.get({ azp: "a.web", target: "a.web" })).token).toBe("t3");
  });

  it("drops an app's tokens, as caller or target, and ignores a token that arrives after", async () => {
    let n = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const c = new TokenCache(async () => {
      const i = ++n;
      if (i === 3) await gate;
      return token(i);
    });
    await c.get({ azp: "a.web", target: "x.web" });
    await c.get({ azp: "b.web", target: "a.web" });
    c.invalidate("a.web");
    const late = c.get({ azp: "c.web", target: "c.web" });
    c.invalidate("c.web");
    release();
    expect((await late).token).toBe("t3");
    expect((await c.get({ azp: "c.web", target: "c.web" })).token).toBe("t4");
    expect((await c.get({ azp: "a.web", target: "x.web" })).token).toBe("t5");
  });

  it("turns refusals into access errors", async () => {
    const c = new TokenCache(async () => {
      throw Object.assign(new Error("no feature"), { status: 403 });
    });
    await expect(c.get({ target: "a.web" })).rejects.toMatchObject({ code: "E_ACCESS_DENIED" });
  });
});

describe("backendUrl", () => {
  it("keeps paths below the backend", () => {
    expect(backendUrl("https://rs.example/acme/", "a.web", "/orders?open=1")).toBe("https://rs.example/acme/a.web/orders?open=1");
    for (const p of ["//evil.example/x", "/../b.web/x", "/%2e%2e/b.web", "orders", "/\\evil"]) {
      expect(() => backendUrl("https://rs.example/acme", "a.web", p), p).toThrow();
    }
  });
});

type Impl = (ctx: unknown, req: unknown) => Promise<FetchResponse>;

function setup(responses: ((url: string, init: RequestInit) => Response)[], answer: { granted: string[]; denied: string[] } = { granted: [], denied: [] }) {
  let impl: Impl | undefined;
  const host = {
    expose: (name: string, fn: Impl, opts: { context?: string }) => {
      if (name === FETCH_METHOD && opts.context === "first") impl = fn;
      return () => undefined;
    },
  };
  let n = 0;
  const source = vi.fn(async () => token(++n));
  const tokens = new TokenCache(source);
  const calls: { url: string; init: RequestInit }[] = [];
  const doFetch = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return responses[calls.length - 1]!(url, init);
  });
  const request = vi.fn(async () => answer);
  const timing = new TimingStore();
  exposeBackendProxy(host as never, { tokens, request, timing, fetch: doFetch as never });
  const ctx = (appId = "a.web") => ({ caller: { kind: "app", appId, instanceId: "i1" }, callerVersion: "1.2.0", signal: new AbortController().signal, deadline: Infinity });
  const call = (req: FetchRequest, c: unknown = ctx()) => impl!(c, req);
  return { call, calls, request, source, ctx, timing };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const text = (r: FetchResponse) => new Response(r.body).text();

describe("rootstock.fetch", () => {
  it("sends the request with a token for the calling app, without the headers an app may not set", async () => {
    const { call, calls, source } = setup([() => json(200, { ok: 1 })]);
    const r = await call({
      method: "post",
      path: "/orders",
      headers: [
        ["Content-Type", "application/json"],
        ["Authorization", "Bearer forged"],
        ["Cookie", "x"],
        ["Rootstock-Tenant", "other"],
        ["Graft-App-Version", "9"],
      ],
      body: "{}",
    });
    expect(r.status).toBe(200);
    expect(await text(r)).toBe('{"ok":1}');
    expect(source).toHaveBeenCalledWith({ azp: "a.web", target: "a.web" });
    const h = calls[0]!.init.headers as Headers;
    expect(calls[0]!.url).toBe("https://rs.example/acme/a.web/orders");
    expect(calls[0]!.init.method).toBe("POST");
    expect(h.get("authorization")).toBe("Bearer t1");
    expect(h.get("cookie")).toBeNull();
    expect(h.get("rootstock-tenant")).toBeNull();
    expect(h.get("graft-app-version")).toBe("1.2.0");
    expect(calls[0]!.init.credentials).toBe("omit");
  });

  it("refuses callers other than apps, bad targets and methods", async () => {
    const { call, ctx } = setup([]);
    await expect(call({ path: "/" }, { ...ctx(), caller: { kind: "host" } })).rejects.toMatchObject({ code: "E_ACCESS_DENIED" });
    await expect(call({ path: "/", target: "../x" })).rejects.toMatchObject({ code: "E_ACCESS_DENIED" });
    await expect(call({ path: "/", method: "CONNECT" })).rejects.toMatchObject({ code: "E_ACCESS_DENIED" });
  });

  it("gets a new token once after a 401", async () => {
    const { call, calls } = setup([() => new Response(null, { status: 401 }), () => json(200, {})]);
    expect((await call({ path: "/x" })).status).toBe(200);
    expect((calls[1]!.init.headers as Headers).get("authorization")).toBe("Bearer t2");
  });

  it("asks for the permissions a backend needs, and sends the request again once allowed", async () => {
    const need = { error: { code: "BIZSNAP_PERMISSION_REQUIRED", message: "m", permissions: ["app:bizsnap.platform:notify.send"] } };
    const { call, calls, request } = setup([() => json(403, need), () => json(202, { sent: true })], { granted: ["app:bizsnap.platform:notify.send"], denied: [] });
    const r = await call({ method: "POST", path: "/notify", body: "{}" });
    expect(r.status).toBe(202);
    expect(request).toHaveBeenCalledWith("a.web", ["app:bizsnap.platform:notify.send"]);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.init.body).toBe("{}");
    expect((calls[1]!.init.headers as Headers).get("authorization")).toBe("Bearer t2");
  });

  it("passes the 403 on when the user refused", async () => {
    const need = { error: { code: "BIZSNAP_PERMISSION_REQUIRED", message: "m", permissions: ["app:x.y:z"] } };
    const { call, calls } = setup([() => json(403, need)]);
    const r = await call({ path: "/x" });
    expect(r.status).toBe(403);
    expect(JSON.parse(await text(r))).toEqual(need);
    expect(calls).toHaveLength(1);
  });

  it("asks for the permissions a Rootstock refusal names, and sends the request again once allowed", async () => {
    const denied = { error: { code: "E_CONSENT_REQUIRED", message: "no", detail: { permissions: ["app:b.web:orders.read"], appId: "a.web", reason: "consent" } } };
    const { call, request } = setup([() => json(403, denied), () => json(200, { ok: 1 })], { granted: ["app:b.web:orders.read"], denied: [] });
    expect((await call({ target: "b.web", path: "/orders" })).status).toBe(200);
    expect(request).toHaveBeenCalledWith("a.web", ["app:b.web:orders.read"]);
    const grant = { error: { code: "E_SCOPE_NOT_GRANTED", message: "no", detail: { permissions: ["app:b.web:orders.read"], reason: "grant" } } };
    const other = setup([() => json(403, grant)]);
    expect((await other.call({ target: "b.web", path: "/orders" })).status).toBe(403);
    expect(other.request).not.toHaveBeenCalled();
  });

  it("passes other 403s on without asking", async () => {
    const { call, request } = setup([() => json(403, { error: { code: "E_FORBIDDEN", message: "no" } })]);
    expect((await call({ path: "/x" })).status).toBe(403);
    expect(request).not.toHaveBeenCalled();
  });

  it("passes Server-Timing on to the app, and keeps the platform's entries of each answer", async () => {
    const st = "db;dur=1, rs-app;dur=4, rs-sql;dur=3;desc=2, rs-gateway;dur=7";
    const { call, timing } = setup([() => new Response("{}", { headers: { "content-type": "application/json", "server-timing": st } }), () => json(200, {})]);
    const r = await call({ target: "b.web", path: "/orders?q=secret" });
    expect(new Headers(r.headers).get("server-timing")).toBe(st);
    await call({ path: "/plain" });
    expect(timing.of("a.web")).toEqual([]);
    expect(timing.of("b.web")).toEqual([
      { at: expect.any(Number), caller: "a.web", target: "b.web", method: "GET", path: "/orders", status: 200, entries: [{ name: "db", dur: 1 }, { name: "rs-app", dur: 4 }, { name: "rs-sql", dur: 3, desc: "2" }, { name: "rs-gateway", dur: 7 }] },
    ]);
  });

  it("buffers stream bodies so that they can be sent again", async () => {
    const { call, calls } = setup([() => new Response(null, { status: 401 }), () => json(200, {})]);
    const body = new Response("chunked").body!;
    await call({ method: "PUT", path: "/f", body });
    expect(await (calls[1]!.init.body as Blob).text()).toBe("chunked");
  });
});

describe("shellBackend", () => {
  it("calls without azp and retries once on 401", async () => {
    let n = 0;
    const source = vi.fn(async () => token(++n));
    const doFetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 401 })).mockResolvedValueOnce(json(200, { items: [] }));
    const b = shellBackend(new TokenCache(source), { target: "bizsnap.platform" }, doFetch as never);
    expect((await b.fetch("/prefs")).status).toBe(200);
    expect(source).toHaveBeenCalledWith({ target: "bizsnap.platform" });
    expect(doFetch.mock.calls[1]![0]).toBe("https://rs.example/acme/bizsnap.platform/prefs");
  });
});
