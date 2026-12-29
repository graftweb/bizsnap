import { beforeEach, describe, expect, it } from "vitest";
import { createHarness } from "./harness.js";
import { decodeJwt } from "./rootstock-stub.js";

const PASSWORD = "correct horse battery";
let h: ReturnType<typeof createHarness>;
let root: string;

beforeEach(async () => {
  h = createHarness();
  expect((await h.createTenant()).status).toBe(201);
  root = (await h.login("root", PASSWORD)).cookie;
});

describe("operator", () => {
  it("needs the operator key", async () => {
    const r = await h.request("/api/operator/tenants", { body: { id: "x" }, origin: null });
    expect(r.status).toBe(401);
  });

  it("registers the tenant with Rootstock", () => {
    const put = h.rootstock.last("/v1/tenants/acme")!;
    expect(put.method).toBe("PUT");
    const reg = put.body as { issuer: string; jwks: { keys: unknown[] }; hostUrl: string; policy: { accessTokenTtlSeconds: number } };
    expect(reg.issuer).toBe("https://host.test/t/acme");
    expect(reg.jwks.keys).toHaveLength(1);
    expect(reg.hostUrl).toBe("http://localhost:8790/host/v1");
    expect(reg.policy.accessTokenTtlSeconds).toBe(120);
    expect(Object.keys(h.rootstock.last("/v1/host-scopes")!.body as object)).toEqual(["users.read", "org.read", "push"]);
    const api = h.rootstock.last("/v1/host-api")!;
    expect(api.method).toBe("PUT");
    expect(Object.keys((api.body as { document: { paths: object } }).document.paths)).toEqual(["/users", "/users/{id}", "/org-units", "/push"]);
  });


  it("makes the first administrator change the operator's password, unless told otherwise", async () => {
    const r = await h.request("/api/operator/tenants", { body: { id: "beta", name: "Beta", admin: { login: "root", name: "Root", password: PASSWORD } }, headers: { authorization: "Bearer operator-key" }, origin: null });
    expect(r.status).toBe(201);
    const s = await h.request("/api/auth/login", { body: { login: "root", password: PASSWORD }, headers: { "x-bizsnap-tenant": "beta" } });
    expect(s.json.mustChangePassword).toBe(true);
    expect((await h.request("/api/auth/session", { cookie: root })).json.mustChangePassword).toBe(false);
  });

  it("refuses an existing tenant", async () => {
    expect((await h.createTenant()).status).toBe(409);
  });

  it("does not take over a Rootstock tenant of another host, unless told to", async () => {
    h.rootstock.tenants.set("beta", { tenantId: "beta", issuer: "https://preview.example/t/beta", hostUrl: "https://beta.preview.example/host/v1" });
    const create = (extra: object = {}) => h.request("/api/operator/tenants", { body: { id: "beta", name: "Beta", admin: { login: "root", name: "Root", password: PASSWORD }, ...extra }, headers: { authorization: "Bearer operator-key" }, origin: null });
    const r = await create();
    expect(r.status).toBe(409);
    expect(r.json.error.detail.rootstock).toEqual({ issuer: "https://preview.example/t/beta", hostUrl: "https://beta.preview.example/host/v1" });
    expect(h.rootstock.tenants.get("beta")!.issuer).toBe("https://preview.example/t/beta");
    expect(h.rootstock.calls.some((c) => c.method === "PUT" && c.path === "/v1/tenants/beta")).toBe(false);
    expect((await create({ adopt: "yes" })).status).toBe(400);

    expect((await create({ adopt: true })).status).toBe(201);
    expect(h.rootstock.tenants.get("beta")!.issuer).toBe("https://host.test/t/beta");
    const audit = await h.env.DB.prepare("SELECT data FROM audit WHERE tenant_id = 'beta' AND action = 'tenant.create'").first<{ data: string }>();
    expect(JSON.parse(audit!.data).adoptedFrom).toBe("https://preview.example/t/beta");
  });

  it("keeps an adopted Rootstock tenant when creating fails", async () => {
    h.rootstock.tenants.set("beta", { tenantId: "beta", issuer: "https://preview.example/t/beta" });
    // (The stub keeps one tenant's host scopes for all: without its GET refused too, they would look declared already.)
    h.rootstock.refused.add("GET /v1/host-scopes");
    h.rootstock.refused.add("PUT /v1/host-scopes");
    const r = await h.request("/api/operator/tenants", { body: { id: "beta", name: "Beta", admin: { login: "root", name: "Root", password: PASSWORD }, adopt: true }, headers: { authorization: "Bearer operator-key" }, origin: null });
    expect(r.status).toBeGreaterThanOrEqual(500);
    expect(h.rootstock.tenants.has("beta")).toBe(true);
    expect(h.rootstock.calls.some((c) => c.method === "DELETE" && c.path === "/v1/tenants/beta")).toBe(false);
  });

  it("takes the tenant from a header only locally, or in a preview that allows it", async () => {
    const health = (env: object) => h.app.fetch(new Request("https://preview.example.com/api/health"), { ...h.env, ...env });
    const refused = await health({});
    expect(refused.status).toBe(500);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe("E_CONFIG");
    expect((await health({ ALLOW_HEADER_TENANT: "1" })).status).toBe(200);
    expect((await health({ TENANT_MODE: "single" })).status).toBe(200);
  });

  it("keeps reserved names from tenants", async () => {
    const r = await h.request("/api/operator/tenants", { body: { id: "www", name: "W", admin: { login: "root", name: "Root", password: PASSWORD } }, headers: { authorization: "Bearer operator-key" }, origin: null });
    expect(r.status).toBe(400);
    const sub = (host: string) => h.app.fetch(new Request(`https://${host}/api/auth/session`), { ...h.env, TENANT_MODE: "subdomain", BASE_DOMAIN: "bizsnap.test" });
    expect((await sub("acme.bizsnap.test")).status).toBe(401);
    // Even a tenant row of that name (made before the name was reserved) is not reached.
    await h.env.DB.prepare("INSERT INTO tenants (id, name, settings, signing_key, created_at) VALUES ('www', 'W', '{}', 'x', 0)").run();
    expect((await sub("www.bizsnap.test")).status).toBe(404);
    expect((await sub("a.b.bizsnap.test")).status).toBe(404);
  });

  it("answers health checks", async () => {
    expect(await h.request("/api/health", { headers: { "x-bizsnap-tenant": "nobody" } })).toMatchObject({ status: 200, json: { ok: true } });
    const built = await h.app.fetch(new Request("http://localhost/api/health"), { ...h.env, BUILD_ID: "abc-1" });
    expect(await built.json()).toEqual({ ok: true, build: "abc-1" });
    expect((await h.request("/api/operator/health")).status).toBe(401);
    const r = await h.request("/api/operator/health", { headers: { authorization: "Bearer operator-key" } });
    expect(r).toMatchObject({ status: 200, json: { ok: true, checks: { db: "ok", packages: "ok", rootstock: "ok" }, rootstockVia: "binding" } });
  });
});

describe("sessions", () => {
  it("signs in and out", async () => {
    const s = await h.request("/api/auth/session", { cookie: root });
    expect(s.status).toBe(200);
    expect(s.json.user.name).toBe("Root");
    expect(s.json.admin).toBe(true);
    expect(s.json.tenant).toEqual({ id: "acme", name: "Acme" });
    expect((await h.request("/api/auth/logout", { method: "POST", cookie: root })).status).toBe(204);
    expect((await h.request("/api/auth/session", { cookie: root })).status).toBe(401);
  });

  it("refuses wrong passwords and locks after five", async () => {
    for (let i = 0; i < 5; i++) expect((await h.login("root", "nope")).status).toBe(401);
    const r = await h.login("root", PASSWORD);
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBeTruthy();
  });

  it("counts wrong current passwords at a password change like failed sign-ins", async () => {
    for (let i = 0; i < 5; i++) expect((await h.request("/api/auth/password", { body: { current: "wrong-password", next: "another password" }, cookie: root })).status).toBe(401);
    expect((await h.request("/api/auth/password", { body: { current: PASSWORD, next: "another password" }, cookie: root })).status).toBe(429);
    expect((await h.login("root", PASSWORD)).status).toBe(429);
  });

  it("refuses cross-origin writes", async () => {
    const r = await h.request("/api/me", { method: "PATCH", body: { name: "x" }, cookie: root, origin: "https://evil.test" });
    expect(r.status).toBe(403);
    expect(r.json.error.code).toBe("E_CSRF");
  });

  it("accepts writes from the Shell's other origins", async () => {
    h.env.SHELL_ORIGINS = "http://localhost:5180";
    expect((await h.request("/api/me", { method: "PATCH", body: { name: "Root" }, cookie: root, origin: "http://localhost:5180" })).status).toBe(200);
    expect((await h.request("/api/me", { method: "PATCH", body: { name: "Root" }, cookie: root, origin: "http://localhost:5181" })).status).toBe(403);
  });

  it("makes new users change their password first", async () => {
    const created = await h.request("/api/admin/users", { body: { login: "bob", name: "Bob", password: "temporary-pass-1" }, cookie: root });
    expect(created.status).toBe(201);
    expect(created.json.roles).toEqual(["member"]);
    const bob = await h.login("bob", "temporary-pass-1");
    expect(bob.json.mustChangePassword).toBe(true);
    expect((await h.request("/api/me", { cookie: bob.cookie })).json.error.code).toBe("E_PASSWORD_CHANGE_REQUIRED");
    expect((await h.request("/api/auth/password", { body: { current: "temporary-pass-1", next: "bobs-own-password" }, cookie: bob.cookie })).status).toBe(204);
    const me = await h.request("/api/me", { cookie: bob.cookie });
    expect(me.status).toBe(200);
    expect(me.json.timeZone).toBe("Asia/Shanghai");
  });
});

describe("admin", () => {
  it("keeps an administrator", async () => {
    const users = await h.request("/api/admin/users", { cookie: root });
    const me = users.json.items[0];
    const r = await h.request(`/api/admin/users/${me.id}`, { method: "PATCH", body: { roles: ["member"], revision: me.revision }, cookie: root });
    expect(r.status).toBe(409);
  });

  it("keeps logins and emails apart", async () => {
    expect((await h.request("/api/admin/users", { body: { login: "bob", name: "Bob", email: "bob@acme.test", password: "temporary-pass-1" }, cookie: root })).status).toBe(201);
    expect((await h.request("/api/admin/users", { body: { login: "bob@acme.test", name: "Other", password: "temporary-pass-1" }, cookie: root })).status).toBe(409);
    expect((await h.request("/api/admin/users", { body: { login: "carol", name: "Carol", email: "root", password: "temporary-pass-1" }, cookie: root })).status).toBe(400);
    expect((await h.request("/api/admin/users", { body: { login: "carol", name: "Carol", email: "BOB@acme.test", password: "temporary-pass-1" }, cookie: root })).status).toBe(409);
    expect((await h.login("bob@acme.test", "temporary-pass-1")).status).toBe(200);
  });

  it("is only for administrators", async () => {
    await h.request("/api/admin/users", { body: { login: "eve", name: "Eve", password: "temporary-pass-1" }, cookie: root });
    const eve = await h.login("eve", "temporary-pass-1");
    await h.request("/api/auth/password", { body: { current: "temporary-pass-1", next: "eves-own-password" }, cookie: eve.cookie });
    expect((await h.request("/api/admin/users", { cookie: eve.cookie })).status).toBe(403);
  });

  it("manages roles", async () => {
    const r = await h.request("/api/admin/roles", { body: { id: "crm.user", name: { "zh-CN": "CRM 用户" }, permissions: ["app:acme.crm.web:*"] }, cookie: root });
    expect(r.status).toBe(201);
    expect((await h.request("/api/admin/roles", { body: { id: "bad", name: "x", permissions: ["nope"] }, cookie: root })).status).toBe(400);
    const list = await h.request("/api/admin/roles", { cookie: root });
    expect(list.json.items.map((x: { id: string }) => x.id)).toEqual(["admin", "member", "crm.user"]);
    expect((await h.request("/api/admin/roles/admin", { method: "DELETE", cookie: root })).status).toBe(409);
  });

  it("writes the audit log", async () => {
    const a = await h.request("/api/admin/audit", { cookie: root });
    expect(a.json.items.map((x: { action: string }) => x.action)).toEqual(["session.login", "tenant.create"]);
  });
});

describe("tokens and permissions", () => {
  let bob: string;
  beforeEach(async () => {
    await h.installApp({ id: "acme.crm.web", scopes: { "deals.read": {}, "deals.write": {} }, delegate: ["app:bizsnap.platform:notify.send", "host:users.read", "app:acme.md.web:customers.read"], reasons: { "host:users.read": "Pick owners" } });
    await h.installApp({ id: "acme.md.web", scopes: { "customers.read": {} } });
    await h.installApp({ id: "bizsnap.platform", scopes: { "notify.send": {}, "prefs.self": {} } });
    await h.request("/api/admin/roles", { body: { id: "crm.user", name: "CRM", permissions: ["app:acme.crm.web:*"] }, cookie: root });
    await h.request("/api/admin/users", { body: { login: "bob", name: "Bob", password: "temporary-pass-1", roles: ["member", "crm.user"] }, cookie: root });
    const first = await h.login("bob", "temporary-pass-1");
    await h.request("/api/auth/password", { body: { current: "temporary-pass-1", next: "bobs-own-password" }, cookie: first.cookie });
    bob = (await h.login("bob", "bobs-own-password")).cookie;
  });

  const assertion = () => decodeJwt((h.rootstock.last("/v1/token")!.body as { subject_token: string }).subject_token);

  it("signs the user's ceiling for the target", async () => {
    const r = await h.request("/api/rootstock-token", { body: { azp: "acme.crm.web", target: "acme.crm.web" }, cookie: bob });
    expect(r.status).toBe(200);
    expect(r.json.gateway).toBe("https://rs.test/acme");
    const a = assertion();
    expect(a.scope).toBe("app:acme.crm.web:* app:bizsnap.platform:audit.write");
    expect(a.azp).toBe("acme.crm.web");
    expect(a.via).toBe("graft");
    expect(a.target).toBe("acme.crm.web");
    expect(a.iss).toBe("https://host.test/t/acme");
    expect((a.claims as { roles: string[] }).roles).toEqual(["crm.user", "member"]);
  });

  it("voids the tokens of the apps a change of roles takes away", async () => {
    const users = (await h.request("/api/admin/users", { cookie: root })).json.items;
    const b = users.find((x: { login: string }) => x.login === "bob");
    const revokes = () => h.rootstock.calls.filter((x) => x.path === `/v1/users/${b.id}/revoke`).map((x) => x.body);
    // Another role that still gives the CRM: nothing is lost.
    await h.request("/api/admin/roles", { body: { id: "crm.reader", name: "CRM reader", permissions: ["app:acme.crm.web:deals.read"] }, cookie: root });
    let r = await h.request(`/api/admin/users/${b.id}`, { method: "PATCH", body: { roles: ["member", "crm.reader"], revision: b.revision }, cookie: root });
    expect(r.status).toBe(200);
    expect(revokes()).toEqual([]);
    r = await h.request(`/api/admin/users/${b.id}`, { method: "PATCH", body: { roles: ["member"], revision: r.json.revision }, cookie: root });
    expect(revokes()).toEqual([{ apps: ["acme.crm.web"] }]);
    const entry = (await h.request("/api/admin/audit", { cookie: root })).json.items.find((x: { action: string }) => x.action === "user.update");
    expect(entry.data.lostApps).toEqual(["acme.crm.web"]);
    // A role that no longer gives an app: for its members only.
    await h.request(`/api/admin/users/${b.id}`, { method: "PATCH", body: { roles: ["member", "crm.user"], revision: r.json.revision }, cookie: root });
    const role = (await h.request("/api/admin/roles", { cookie: root })).json.items.find((x: { id: string }) => x.id === "crm.user");
    await h.request("/api/admin/roles/crm.user", { method: "PATCH", body: { permissions: ["app:acme.md.web:customers.read"], revision: role.revision }, cookie: root });
    expect(revokes()).toEqual([{ apps: ["acme.crm.web"] }, { apps: ["acme.crm.web"] }]);
  });

  it("asks Rootstock again once after a 5xx", async () => {
    const tokenCalls = () => h.rootstock.calls.filter((x) => x.path === "/v1/token").length;
    let before = tokenCalls();
    h.rootstock.refusedOnce.add("POST /v1/token");
    expect((await h.request("/api/rootstock-token", { body: { azp: "acme.crm.web", target: "acme.crm.web" }, cookie: bob })).status).toBe(200);
    expect(tokenCalls() - before).toBe(2);
    before = tokenCalls();
    h.rootstock.refused.add("POST /v1/token");
    // Another target: the token client keeps the token it just got.
    const r = await h.request("/api/rootstock-token", { body: { target: "bizsnap.platform" }, cookie: bob });
    h.rootstock.refused.delete("POST /v1/token");
    expect(r.status).toBe(502);
    expect(r.json.error).toMatchObject({ code: "E_UPSTREAM", detail: { code: "E_INTERNAL", status: 500 } });
    expect(tokenCalls() - before).toBe(2);
  });

  it("refuses apps the user has no function of", async () => {
    const r = await h.request("/api/rootstock-token", { body: { target: "acme.md.web" }, cookie: bob });
    expect(r.status).toBe(403);
  });

  it("asks, remembers and revokes", async () => {
    const before = await h.request("/api/permissions?app=acme.crm.web", { cookie: bob });
    expect(before.json.granted).toEqual([]);
    expect(before.json.unavailable).toEqual(["app:acme.md.web:customers.read"]);
    expect(before.json.requested.find((x: { permission: string }) => x.permission === "host:users.read").reason).toBe("Pick owners");

    const grant = await h.request("/api/permissions/grant", { body: { app: "acme.crm.web", allow: ["app:bizsnap.platform:notify.send", "app:acme.md.web:customers.read"] }, cookie: bob });
    expect(grant.json).toEqual({ granted: ["app:bizsnap.platform:notify.send"], denied: ["app:acme.md.web:customers.read"] });

    const check = await h.request("/api/permissions/check", { body: { app: "acme.crm.web", permissions: ["app:bizsnap.platform:notify.send", "host:users.read", "app:acme.crm.web:deals.write"] }, cookie: bob });
    expect(check.json).toEqual({ "app:bizsnap.platform:notify.send": true, "host:users.read": false, "app:acme.crm.web:deals.write": true });

    await h.request("/api/rootstock-token", { body: { azp: "acme.crm.web", target: "acme.crm.web" }, cookie: bob });
    expect(assertion().scope).toBe("app:acme.crm.web:* app:bizsnap.platform:audit.write app:bizsnap.platform:notify.send");

    expect((await h.request("/api/permissions/acme.crm.web", { method: "DELETE", cookie: bob })).status).toBe(204);
    const after = await h.request("/api/permissions?app=acme.crm.web", { cookie: bob });
    expect(after.json.granted).toEqual([]);
  });

  it("applies what an administrator trusts for everyone", async () => {
    await h.env.DB.prepare("INSERT INTO pretrusted (tenant_id, app_id, permission) VALUES ('acme', 'acme.crm.web', 'host:users.read')").run();
    await h.request("/api/rootstock-token", { body: { azp: "acme.crm.web", target: "acme.crm.web" }, cookie: bob });
    expect(assertion().scope).toBe("app:acme.crm.web:* app:bizsnap.platform:audit.write host:users.read");
  });

  it("lets apps of one package use each other by role, without asking", async () => {
    await h.env.DB.prepare("UPDATE apps SET package_id = 'acme.crm' WHERE app_id = 'acme.crm.web'").run();
    await h.installApp({ id: "acme.crm.reports", package: "acme.crm", scopes: { read: {} } });
    const role = (await h.request("/api/admin/roles", { cookie: root })).json.items.find((r: { id: string }) => r.id === "crm.user");
    await h.request("/api/admin/roles/crm.user", { method: "PATCH", body: { permissions: ["app:acme.crm.web:*", "app:acme.crm.reports:read"], revision: role.revision }, cookie: root });
    await h.request("/api/rootstock-token", { body: { azp: "acme.crm.web", target: "acme.crm.web" }, cookie: bob });
    expect(assertion().scope).toBe("app:acme.crm.reports:read app:acme.crm.web:* app:bizsnap.platform:audit.write");
    await h.request("/api/rootstock-token", { body: { azp: "acme.crm.web", target: "acme.crm.reports" }, cookie: bob });
    expect(assertion().scope).toBe("app:acme.crm.reports:read app:acme.crm.web:* app:bizsnap.platform:audit.write");
    const check = await h.request("/api/permissions/check", { body: { app: "acme.crm.web", permissions: ["app:acme.crm.reports:read", "app:acme.md.web:customers.read"] }, cookie: bob });
    expect(check.json).toEqual({ "app:acme.crm.reports:read": true, "app:acme.md.web:customers.read": false });
    // Another package's app gets nothing of it without delegation.
    await h.request("/api/rootstock-token", { body: { azp: "acme.md.web", target: "acme.crm.reports" }, cookie: bob }).then((r) => expect(r.status).toBe(403));
  });

  it("keeps quiet after a deny", async () => {
    await h.request("/api/permissions/grant", { body: { app: "acme.crm.web", allow: [], deny: ["host:users.read"] }, cookie: bob });
    expect((await h.request("/api/permissions?app=acme.crm.web", { cookie: bob })).json.denied).toEqual(["host:users.read"]);
  });

  it("keeps the offline consent in step", async () => {
    await h.installApp({ id: "acme.sync.job", scopes: { run: {} }, delegate: ["app:bizsnap.platform:notify.send"], offline: true });
    await h.request(`/api/admin/roles/crm.user`, { method: "PATCH", body: { permissions: ["app:acme.crm.web:*", "app:acme.sync.job:*"], revision: 1 }, cookie: root });
    await h.request("/api/permissions/grant", { body: { app: "acme.sync.job", allow: ["app:bizsnap.platform:notify.send"] }, cookie: bob });
    const put = h.rootstock.last(/^\/v1\/users\/[^/]+\/consents\/acme.sync.job$/)!;
    expect(put.method).toBe("PUT");
    expect(put.body).toEqual({ scopes: [{ resource: "app:acme.sync.job", access: ["*"] }, { resource: "app:bizsnap.platform", access: ["audit.write", "notify.send"] }], offline: true });
    await h.request("/api/permissions/acme.sync.job", { method: "DELETE", cookie: bob });
    expect(h.rootstock.last(/consents\/acme.sync.job$/)!.method).toBe("DELETE");
  });
});
