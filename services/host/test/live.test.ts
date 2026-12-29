import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { generateSigningKey } from "@graftweb/rootstock-host";
import { signJwt } from "@graftweb/rootstock-protocol";
import { rootstockPackage } from "./fixtures.js";
import { createHarness, ORIGIN } from "./harness.js";

const PASSWORD = "correct horse battery";
const platformZip = rootstockPackage({ id: "bizsnap.platform", scopes: { "notify.send": {}, "prefs.self": {} }, requests: { app: ["host:push"] } }, "1.0.0");
let h: ReturnType<typeof createHarness>;
let root: string;
let signer: Awaited<ReturnType<typeof generateSigningKey>>;

// One key for every test: the host caches Rootstock's keys per gateway URL, as in production.
beforeAll(async () => {
  signer = await generateSigningKey("EdDSA");
});

beforeEach(async () => {
  h = createHarness({ platformPackage: async () => platformZip });
  h.rootstock.jwks.keys.push(signer.publicJwk);
  const t = await h.createTenant();
  expect(t.json.platform).toMatchObject({ installed: true, version: expect.stringMatching(/^1\.0\.0\+[0-9a-f]{8}$/) });
  root = (await h.login("root", PASSWORD)).cookie;
});

/** A token Rootstock would send with env.RS.host(). */
async function hostToken(o: { appId: string; userId?: string; scopes: string[]; tenant?: string }) {
  const now = Math.floor(Date.now() / 1000);
  return signJwt(
    { alg: "EdDSA", kid: signer.publicJwk.kid, typ: "at+jwt" },
    { iss: "https://rs.test", aud: "host", tnt: o.tenant ?? "acme", azp: o.appId, ...(o.userId ? { sub: o.userId } : {}), act: { sub: "app:" + o.appId }, scope: o.scopes.join(" "), iat: now, exp: now + 120, jti: crypto.randomUUID() },
    signer.key.key,
  );
}

async function hostCall(path: string, token: string, init: RequestInit = {}): Promise<{ status: number; json: any }> {
  const res = await h.app.fetch(new Request(ORIGIN + "/host/v1" + path, { ...init, headers: { authorization: "Bearer " + token, ...(init.body ? { "content-type": "application/json" } : {}) } }), h.env);
  return { status: res.status, json: await res.json().catch(() => undefined) };
}

describe("platform app", () => {
  it("is deployed with the tenant, with its grant, and recorded as an app", async () => {
    const p = h.rootstock.apps.get("bizsnap.platform")!;
    expect(p.active).toBeTruthy();
    expect(p.grant).toMatchObject({ app: [{ resource: "host:push", access: ["call"] }], delegate: [] });
    const row = await h.env.DB.prepare("SELECT package_id, has_back_end FROM apps WHERE app_id = 'bizsnap.platform'").first();
    expect(row).toEqual({ package_id: "bizsnap", has_back_end: 1 });
    // Administrators read what its scopes are for in their language.
    const perms = (await h.request("/api/admin/permissions", { cookie: root })).json.items as { permission: string; description?: unknown }[];
    expect(perms.find((x) => x.permission === "app:bizsnap.platform:notify.send")!.description).toEqual({ "zh-CN": "向用户发送通知", en: "Send notifications to users" });
    // The Shell gets a token for it with the user's base permissions.
    const tok = await h.request("/api/rootstock-token", { body: { target: "bizsnap.platform" }, cookie: root });
    expect(tok.status).toBe(200);
  });

  it("is deployed again on request, without a new deployment when nothing changed", async () => {
    const before = h.rootstock.apps.get("bizsnap.platform")!.deployments.length;
    const described = () => h.rootstock.calls.filter((x) => x.method === "PUT" && (x.path === "/v1/host-api" || x.path === "/v1/host-scopes")).length;
    const puts = described();
    const r = await h.request("/api/operator/tenants/acme/platform", { method: "POST", headers: { authorization: "Bearer operator-key" }, origin: null });
    expect(r.status).toBe(200);
    // The host's scopes and API description are declared already: not again.
    expect(described()).toBe(puts);
    expect(h.rootstock.calls.some((x) => x.method === "GET" && x.path === "/v1/host-api")).toBe(true);
    expect(r.json).toMatchObject({ digest: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(h.rootstock.apps.get("bizsnap.platform")!.deployments.length).toBe(before);
  });

  it("tells whether the tenant runs the bundled one", async () => {
    const r = await h.request("/api/operator/tenants/acme/platform", { headers: { authorization: "Bearer operator-key" } });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ bundled: { version: expect.stringMatching(/^1\.0\.0\+[0-9a-f]{8}$/) }, active: { deployment: h.rootstock.apps.get("bizsnap.platform")!.active }, upToDate: true });
    expect(r.json.active.digest).toBe(r.json.bundled.digest);
    expect(r.json.bundled.version).toBe("1.0.0+" + r.json.bundled.digest.slice(0, 8));
  });
});

describe("host API", () => {
  it("answers the directory to apps with users.read", async () => {
    await h.request("/api/admin/org-units", { body: { name: "Sales" }, cookie: root });
    const units = (await h.request("/api/admin/org-units", { cookie: root })).json.items;
    await h.request("/api/admin/users", { body: { login: "ann", name: "Ann", email: "ann@acme.test", password: "temporary-pass-1", orgUnits: [units[0].id] }, cookie: root });
    const t = await hostToken({ appId: "acme.crm.web", userId: "u1", scopes: ["users.read", "org.read"] });
    const found = (await hostCall("/users?q=ann", t)) as { status: number; json: any };
    expect(found.status).toBe(200);
    expect(found.json.items).toEqual([{ id: expect.any(String), name: "Ann", email: "ann@acme.test", orgUnits: [units[0].id], status: "active" }]);
    expect((await hostCall("/users/" + found.json.items[0].id, t)).json.name).toBe("Ann");
    expect((await hostCall("/org-units", t)).json.items).toEqual([{ id: units[0].id, name: "Sales" }]);
  });

  it("asks for the delegated permission when the token lacks the scope", async () => {
    const r = await hostCall("/users?q=x", await hostToken({ appId: "acme.crm.web", userId: "u1", scopes: [] }));
    expect(r.status).toBe(403);
    expect(r.json.error).toMatchObject({ code: "BIZSNAP_PERMISSION_REQUIRED", permissions: ["host:users.read"] });
    const asApp = await hostCall("/users?q=x", await hostToken({ appId: "acme.crm.web", scopes: [] }));
    expect(asApp.json.error.code).toBe("E_FORBIDDEN");
  });

  it("refuses bad tokens", async () => {
    expect((await hostCall("/users", "nonsense")).status).toBe(401);
    expect((await hostCall("/users", await hostToken({ appId: "x.y", scopes: ["users.read"], tenant: "nope" }))).status).toBe(401);
  });

  it("lets only the platform app push", async () => {
    const body = JSON.stringify({ events: [{ userId: "u1", event: "notification", data: { id: "n1" } }] });
    expect((await hostCall("/push", await hostToken({ appId: "acme.crm.web", scopes: ["push"] }), { method: "POST", body })).status).toBe(403);
    expect((await hostCall("/push", await hostToken({ appId: "bizsnap.platform", scopes: ["push"] }), { method: "POST", body })).status).toBe(202);
  });
});

describe("live events", () => {
  async function open(cookie: string) {
    const res = await h.app.fetch(new Request(ORIGIN + "/api/events", { headers: { cookie, "x-bizsnap-tenant": "acme" } }), h.env);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let text = "";
    return {
      async until(s: string) {
        while (!text.includes(s)) {
          const { done, value } = await reader.read();
          if (done) break;
          text += dec.decode(value);
        }
        return text;
      },
    };
  }

  it("streams pushes, permission changes and the end of the session", async () => {
    const me = (await h.request("/api/me", { cookie: root })).json;
    const live = await open(root);
    await live.until(": connected");
    await hostCall("/push", await hostToken({ appId: "bizsnap.platform", scopes: ["push"] }), { method: "POST", body: JSON.stringify({ events: [{ userId: me.id, event: "notification", data: { id: "n1", title: "Hi" } }] }) });
    expect(await live.until("event: notification")).toContain('"title":"Hi"');
    await h.installApp({ id: "acme.crm.web", delegate: ["host:users.read"] });
    await h.request("/api/permissions/grant", { body: { app: "acme.crm.web", allow: ["host:users.read"] }, cookie: root });
    expect(await live.until("event: permissions.changed")).toContain('"app":"acme.crm.web"');
    await h.request("/api/auth/logout", { method: "POST", cookie: root });
    expect(await live.until("event: session.ended")).toContain('"reason":"logout"');
  });
});

describe("business audit and defaults", () => {
  it("reads the platform's audit as the host", async () => {
    let auth = "";
    h.rootstock.gateway.set("bizsnap.platform /audit", (req) => {
      auth = req.headers.get("authorization") ?? "";
      return Response.json({ items: [{ id: "1", source: "business", action: "deal.win" }] });
    });
    const r = await h.request("/api/admin/audit?source=business&action=deal.win", { cookie: root });
    expect(r.json.items[0].action).toBe("deal.win");
    expect(auth).toMatch(/^Bearer ey/);
  });

  it("puts the Server-Timing of the answers it relays after its own", async () => {
    h.rootstock.gateway.set("bizsnap.platform /defaults", () => Response.json({ items: [] }, { headers: { "server-timing": "rs-app;dur=4, rs-sql;dur=2;desc=1, rs-gateway;dur=6" } }));
    const r = await h.request("/api/admin/defaults", { cookie: root });
    expect(r.status).toBe(200);
    expect(r.headers.get("server-timing")).toMatch(/^app;dur=\d+, rs-app;dur=4, rs-sql;dur=2;desc=1, rs-gateway;dur=6$/);
    expect((await h.request("/api/me", { cookie: root })).headers.get("server-timing")).toMatch(/^app;dur=\d+$/);
  });

  it("names the app that wrote an entry of Rootstock's audit", async () => {
    await h.installApp({ id: "acme.crm.web" });
    await h.env.DB.prepare("UPDATE apps SET name = ? WHERE app_id = 'acme.crm.web'").bind(JSON.stringify({ "zh-CN": "客户管理", en: "CRM" })).run();
    h.rootstock.audit.push(
      { id: "3", occurredAt: 3, action: "deal.approve", source: "app", appId: "acme.crm.web", actor: { kind: "app", appId: "acme.crm.web", principal: "user", userId: "u1", chain: ["acme.sales.web"] } },
      { id: "2", occurredAt: 2, action: "export.run", source: "app", appId: "acme.gone.web", actor: { kind: "app", appId: "acme.gone.web", principal: "app" } },
      { id: "1", occurredAt: 1, action: "deployment.create", source: "admin", appId: "acme.crm.web", actor: { kind: "tenant-key" } },
    );
    const r = await h.request("/api/admin/audit?source=platform", { cookie: root });
    expect(r.json.items.map((e: any) => [e.action, e.actor])).toEqual([
      ["deployment.create", { type: "system", name: "host" }],
      ["export.run", { type: "app", id: "acme.gone.web" }],
      ["deal.approve", { type: "app", id: "acme.crm.web", name: { "zh-CN": "客户管理", en: "CRM" } }],
    ]);
    expect(r.json.items[2].chain).toEqual(["acme.sales.web"]);
  });

  it("publishes preference defaults through the platform", async () => {
    let body: unknown;
    h.rootstock.gateway.set("bizsnap.platform /defaults/dashboard", async (req) => {
      body = await req.json();
      return new Response(null, { status: 204 });
    });
    const r = await h.request("/api/admin/defaults/dashboard", { method: "PUT", body: { role: "member", value: { cells: [] } }, cookie: root });
    expect(r.status).toBe(204);
    expect(body).toEqual({ role: "member", value: { cells: [] } });
  });

  it("checks the key of a default to delete", async () => {
    expect((await h.request("/api/admin/defaults/..%2Faudit", { method: "DELETE", cookie: root })).status).toBe(400);
  });
});
