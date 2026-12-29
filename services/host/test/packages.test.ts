import { beforeEach, describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { checkPackage, pack, unpack } from "@bizsnap/manifest";
import { bizsnapPackage, crm } from "./fixtures.js";
import { createHarness } from "./harness.js";

const PASSWORD = "correct horse battery";
let h: ReturnType<typeof createHarness>;
let root: string;

beforeEach(async () => {
  h = createHarness();
  await h.createTenant();
  root = (await h.login("root", PASSWORD)).cookie;
});

async function upload(zip: Uint8Array) {
  return h.request("/api/admin/packages", { raw: zip, cookie: root });
}

async function install(id: string, body: Record<string, unknown>) {
  const r = await h.request(`/api/admin/packages/${id}/install`, { body, cookie: root });
  await h.settle();
  const job = r.status === 202 ? await h.request(`/api/admin/jobs/${r.json.id}`, { cookie: root }) : r;
  return { start: r, job: job.json };
}

describe("upload and plan", () => {
  it("checks, stores and plans a package", async () => {
    const r = await upload(crm());
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ id: "acme.crm", version: "1.0.0" });
    const plan = r.json.plan;
    expect(plan.apps).toEqual([{ appId: "acme.crm.web", frontEnd: true, backEnd: true, change: "add" }]);
    expect(plan.appPermissions.map((p: { permission: string }) => p.permission)).toEqual(["app:bizsnap.platform:notify.send"]);
    expect(plan.needsApproval).toEqual([]);
    expect(plan.delegated.map((p: { permission: string; reason: string; preTrustable: boolean }) => [p.permission, p.reason, p.preTrustable])).toEqual([
      ["app:bizsnap.platform:notify.send", "Tell owners", true],
      ["host:users.read", "Pick owners", true],
    ]);
    expect(plan.secrets).toEqual([{ appId: "acme.crm.web", name: "API_KEY", required: true, set: false }]);
    expect(plan.resources).toEqual([{ appId: "acme.crm.web", binding: "DB", type: "sql" }]);
    expect(plan.blocking).toEqual([]);
  });

  it("refuses the same version with other contents", async () => {
    await upload(crm());
    expect((await upload(crm())).status).toBe(201);
    expect((await upload(crm("1.0.0", { code: "export default {}" }))).status).toBe(409);
  });

  it("are deleted with their tenant", async () => {
    await upload(crm());
    const r = await h.request("/api/operator/tenants/acme", { method: "DELETE", headers: { authorization: "Bearer operator-key" }, origin: null });
    expect(r.status).toBe(204);
    expect((await h.env.PACKAGES.list({ prefix: "t/acme/" })).objects).toEqual([]);
    expect(await h.env.DB.prepare("SELECT count(*) AS n FROM package_versions").first()).toEqual({ n: 0 });
    expect((await h.createTenant()).status).toBe(201);
    root = (await h.login("root", PASSWORD)).cookie;
    expect((await h.request("/api/admin/packages", { cookie: root })).json.items).toEqual([]);
  });

  it("refuses packages that unpack too large or name paths outside", async () => {
    const { zipSync, strToU8 } = await import("fflate");
    const bomb = await upload(zipSync({ "bizsnap.json": strToU8("{}"), "assets/a.bin": new Uint8Array(65 * 1024 * 1024) }));
    expect(bomb.status).toBe(422);
    expect(bomb.json.error.message).toMatch(/unpacks to more than/);
    const outside = await upload(zipSync({ "bizsnap.json": strToU8("{}"), "assets/../../x": strToU8("x") }));
    expect(outside.status).toBe(422);
    expect(outside.json.error.message).toMatch(/plain relative path/);
  });

  it("refuses a front end that Graft refuses, with the issues bizsnap check reports", async () => {
    const files = unpack(crm());
    files.set("apps/acme.crm.web.graft", zipSync({ "graft.json": strToU8(JSON.stringify({ graft: 1, id: "acme.crm.web", version: "1.0.0", routing: { bindable: true } })), "__graft/x.js": strToU8("") }));
    const zip = pack(files);
    const local = await checkPackage(zip);
    expect(local.ok).toBe(false);
    const r = await upload(zip);
    expect(r.status).toBe(422);
    expect(r.json.error.detail.issues).toEqual(local.issues);
  });

  it("refuses broken packages", async () => {
    const r = await upload(new TextEncoder().encode("not a zip"));
    expect(r.status).toBe(422);
    expect(r.json.error.code).toBe("E_PACKAGE_INVALID");
  });

  it("leaves the implicit business audit out of the decisions", async () => {
    const r = await upload(crm("1.0.0", { requests: { delegate: ["app:bizsnap.platform:audit.write", "host:users.read"] } }));
    expect(r.json.plan.delegated.map((p: { permission: string }) => p.permission)).toEqual(["host:users.read"]);
  });

  it("needs an administrator for privileged application permissions", async () => {
    const r = await upload(crm("1.0.0", { requests: { app: ["host:users.read", "app:bizsnap.platform:users.all", "app:acme.other.web:x"] } }));
    expect(r.json.plan.needsApproval.map((p: { permission: string }) => p.permission)).toEqual(["host:users.read", "app:bizsnap.platform:users.all", "app:acme.other.web:x"]);
  });
});

describe("install, upgrade, rollback, uninstall", () => {
  beforeEach(async () => {
    await upload(crm());
  });

  it("needs required secrets", async () => {
    const { start } = await install("acme.crm", { version: "1.0.0" });
    expect(start.status).toBe(422);
    expect(start.json.error.detail.secrets).toEqual(["acme.crm.web API_KEY"]);
  });

  it("installs: resources, deploy with its grant, catalog", async () => {
    const { start, job } = await install("acme.crm", { version: "1.0.0", secrets: { "acme.crm.web": { API_KEY: "k" } }, preTrusted: ["acme.crm.web host:users.read"], quotas: { "acme.crm.web": { DB: 1 << 30 } }, createRoles: ["crm.user"] });
    expect(start.status).toBe(202);
    expect(job.status).toBe("succeeded");
    expect(job.steps.map((s: { name: string; status: string }) => `${s.name}:${s.status}`)).toEqual(["resources:done", "deploy:done", "catalog:done"]);
    // The grant goes with the deployment, and Rootstock refuses it if the grant lacks anything the package asks for.
    expect(h.rootstock.calls.some((c) => c.path.endsWith("/grant") && c.method === "PUT")).toBe(false);
    expect(h.rootstock.last("/v1/apps/acme.crm.web/deployments")!.body).toMatchObject({ grant: { ifMatch: 0, offline: false }, requireGrant: true });

    const app = h.rootstock.apps.get("acme.crm.web")!;
    expect(app.secrets.has("API_KEY")).toBe(true);
    expect(app.grant).toMatchObject({ app: [{ resource: "app:bizsnap.platform", access: ["notify.send"] }], delegate: [{ resource: "app:bizsnap.platform", access: ["notify.send", "audit.write"] }, { resource: "host:users.read", access: ["call"] }], offline: false });
    expect(app.resources).toEqual([{ binding: "DB", granted: true, quota: 1 << 30 }]);
    expect(app.active).toBeTruthy();

    const pkgs = await h.request("/api/admin/packages", { cookie: root });
    expect(pkgs.json.items[0].installed).toMatchObject({ version: "1.0.0", status: "installed" });
    const roles = await h.request("/api/admin/roles", { cookie: root });
    expect(roles.json.items.find((r: { id: string }) => r.id === "crm.user")).toMatchObject({ permissions: ["app:acme.crm.web:*"], source: { package: "acme.crm", role: "crm.user" } });

    // The catalog: root sees everything; a member sees nothing until a role gives the app.
    const cat = await h.request("/api/catalog", { cookie: root });
    expect(cat.json.revision).toBe(1);
    const p = cat.json.packages[0];
    expect(p.apps[0]).toMatchObject({ appId: "acme.crm.web", version: "1.0.0", hasBackend: true });
    expect(p.apps[0].contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(p.routes).toEqual([{ path: "/crm", app: "acme.crm.web" }]);
    expect(p.requires).toBeUndefined();
    expect(p.widgets[0].id).toBe("pipeline");
    expect(p.shortcuts[0].iconUrl).toBe("/api/catalog/packages/acme.crm/1.0.0/files/assets/icon.svg");
    const graft = await h.app.fetch(new Request("http://localhost:8790" + p.apps[0].url, { headers: { cookie: root } }), h.env);
    expect(graft.status).toBe(200);
    expect((await graft.arrayBuffer()).byteLength).toBeGreaterThan(100);
    const icon = await h.app.fetch(new Request("http://localhost:8790" + p.iconUrl, { headers: { cookie: root } }), h.env);
    expect(await icon.text()).toContain("<svg");

    await h.request("/api/admin/users", { body: { login: "bob", name: "Bob", password: "temporary-pass-1" }, cookie: root });
    const first = await h.login("bob", "temporary-pass-1");
    await h.request("/api/auth/password", { body: { current: "temporary-pass-1", next: "bobs-own-password" }, cookie: first.cookie });
    const bob = (await h.login("bob", "bobs-own-password")).cookie;
    expect((await h.request("/api/catalog", { cookie: bob })).json.packages).toEqual([]);

    // The installed app now takes tokens, with the administrator's trust in the ceiling.
    const tok = await h.request("/api/rootstock-token", { body: { azp: "acme.crm.web", target: "acme.crm.web" }, cookie: root });
    expect(tok.status).toBe(200);
    const perms = await h.request("/api/permissions?app=acme.crm.web", { cookie: root });
    expect(perms.json.preTrusted).toEqual(["host:users.read"]);
    expect(perms.json.granted).toEqual(["host:users.read"]);
  });

  it("answers what the Shell asks first in one or two round trips to D1", async () => {
    await install("acme.crm", { version: "1.0.0", secrets: { "acme.crm.web": { API_KEY: "k" } } });
    const trips = (h.env.DB as unknown as { trips: { n: number } }).trips;
    const count = async (f: () => Promise<{ status: number }>) => {
      const before = trips.n;
      expect((await f()).status).toBe(200);
      return trips.n - before;
    };
    expect(await count(() => h.request("/api/auth/session", { cookie: root }))).toBe(1);
    expect(await count(() => h.request("/api/catalog", { cookie: root }))).toBe(2);
    expect(await count(() => h.request("/api/rootstock-token", { body: { target: "acme.crm.web" }, cookie: root }))).toBe(2);
    const url = (await h.request("/api/catalog", { cookie: root })).json.packages[0].apps[0].url as string;
    expect(await count(async () => h.app.fetch(new Request("http://localhost:8790" + url, { headers: { cookie: root } }), h.env))).toBe(2);
  });

  it("upgrades, and rolls back", async () => {
    await install("acme.crm", { version: "1.0.0", secrets: { "acme.crm.web": { API_KEY: "k" } } });
    const firstActive = h.rootstock.apps.get("acme.crm.web")!.active;
    const up = await upload(crm("1.1.0", { code: "export default { fetch() { return new Response('v2') } }", requests: { app: ["app:bizsnap.platform:notify.send", "app:bizsnap.platform:audit.write"], delegate: ["app:bizsnap.platform:notify.send", "host:users.read"] } }));
    expect(up.json.plan.from).toBe("1.0.0");
    expect(up.json.plan.apps[0].change).toBe("update");
    expect(up.json.plan.appPermissions.filter((p: { new: boolean }) => p.new).map((p: { permission: string }) => p.permission)).toEqual(["app:bizsnap.platform:audit.write"]);
    expect(up.json.plan.secrets[0].set).toBe(true);

    const { job } = await install("acme.crm", { version: "1.1.0" });
    expect(job.kind).toBe("upgrade");
    expect(job.status).toBe("succeeded");
    const secondActive = h.rootstock.apps.get("acme.crm.web")!.active;
    expect(secondActive).not.toBe(firstActive);
    expect((await h.request("/api/catalog", { cookie: root })).json.packages[0].version).toBe("1.1.0");

    const older = await h.request("/api/admin/packages/acme.crm/install", { body: { version: "1.0.0" }, cookie: root });
    expect(older.status).toBe(400);

    const rb = await h.request("/api/admin/packages/acme.crm/rollback", { body: { version: "1.0.0" }, cookie: root });
    expect(rb.status).toBe(202);
    await h.settle();
    const rj = (await h.request(`/api/admin/jobs/${rb.json.id}`, { cookie: root })).json;
    expect(rj.status).toBe("succeeded");
    expect(rj.steps.map((s: { name: string }) => s.name)).toEqual(["grant", "resources", "rollback", "catalog"]);
    const a = h.rootstock.apps.get("acme.crm.web")!;
    expect(a.deployments.find((d) => d.id === a.active)!.digest).toBe(a.deployments.find((d) => d.id === firstActive)!.digest);
    expect((await h.request("/api/catalog", { cookie: root })).json.packages[0].version).toBe("1.0.0");
  });

  it("tells an upgrade the approvals and the trust in effect, which it keeps when sent back", async () => {
    const asks = { requests: { app: ["host:users.read"], delegate: ["app:bizsnap.platform:notify.send", "host:users.read"] } };
    await upload(crm("2.0.0", asks));
    await install("acme.crm", { version: "2.0.0", secrets: { "acme.crm.web": { API_KEY: "k" } }, approve: ["acme.crm.web host:users.read"], preTrusted: ["acme.crm.web host:users.read"] });
    const up = await upload(crm("2.1.0", { ...asks, code: "export default { fetch() { return new Response('v2') } }" }));
    const plan = up.json.plan;
    expect(plan.needsApproval).toEqual([{ appId: "acme.crm.web", permission: "host:users.read", new: false, kind: "app", approved: true }]);
    expect(plan.delegated.map((d: { permission: string; preTrusted?: boolean }) => [d.permission, d.preTrusted ?? false])).toEqual([
      ["app:bizsnap.platform:notify.send", false],
      ["host:users.read", true],
    ]);
    // The trust is what it is now: the package page changes it outside jobs.
    await h.request("/api/admin/packages/acme.crm/delegated", { method: "PUT", body: { preTrusted: [] }, cookie: root });
    const again = (await h.request("/api/admin/packages/acme.crm/plan?version=2.1.0", { cookie: root })).json;
    expect(again.delegated.some((d: { preTrusted?: boolean }) => d.preTrusted)).toBe(false);

    // The Shell sends the decisions back as the plan gave them; leaving one out takes it away.
    const keep = (q: { appId: string; permission: string }) => `${q.appId} ${q.permission}`;
    const { job } = await install("acme.crm", { version: "2.1.0", approve: plan.needsApproval.filter((p: { approved?: boolean }) => p.approved).map(keep) });
    expect(job.status).toBe("succeeded");
    expect(h.rootstock.apps.get("acme.crm.web")!.grant).toMatchObject({ app: [{ resource: "host:users.read", access: ["call"] }] });
  });

  it("names who ran a job in the audit, and shows the package's scope descriptions", async () => {
    await upload(
      bizsnapPackage({
        id: "acme.notes",
        version: "1.0.0",
        name: "Notes",
        apps: [{ id: "acme.notes.web", scopes: { "notes.read": { description: "Read notes" }, "notes.write": { description: "Write notes" } } }],
        scopes: { "app:acme.notes.web:notes.read": { description: { "zh-CN": "查看笔记", en: "Read notes" } } },
      }),
    );
    expect((await install("acme.notes", { version: "1.0.0" })).job.status).toBe("succeeded");
    const row = await h.env.DB.prepare("SELECT actor_id, actor_name FROM audit WHERE tenant_id = 'acme' AND action = 'package.install'").first<{ actor_id: string; actor_name: string }>();
    expect(row!.actor_name).toBe("Root");
    const perms = (await h.request("/api/admin/permissions", { cookie: root })).json.items as { permission: string; description?: unknown }[];
    expect(perms.find((p) => p.permission === "app:acme.notes.web:notes.read")!.description).toEqual({ "zh-CN": "查看笔记", en: "Read notes" });
    expect(perms.find((p) => p.permission === "app:acme.notes.web:notes.write")!.description).toBe("Write notes");
  });

  it("rolls back with the pre-trust as it is now, for what the older version asks", async () => {
    await install("acme.crm", { version: "1.0.0", secrets: { "acme.crm.web": { API_KEY: "k" } }, preTrusted: ["acme.crm.web host:users.read"] });
    await upload(crm("1.1.0", { requests: { app: ["app:bizsnap.platform:notify.send"], delegate: ["app:bizsnap.platform:notify.send", "host:users.read", "host:org.read"] } }));
    await install("acme.crm", { version: "1.1.0", preTrusted: ["acme.crm.web host:users.read"] });
    const put = await h.request("/api/admin/packages/acme.crm/delegated", { method: "PUT", body: { preTrusted: ["acme.crm.web app:bizsnap.platform:notify.send", "acme.crm.web host:org.read"] }, cookie: root });
    expect(put.status).toBe(204);
    const rb = await h.request("/api/admin/packages/acme.crm/rollback", { body: { version: "1.0.0" }, cookie: root });
    await h.settle();
    expect((await h.request(`/api/admin/jobs/${rb.json.id}`, { cookie: root })).json.status).toBe("succeeded");
    expect((await h.request("/api/permissions?app=acme.crm.web", { cookie: root })).json.preTrusted).toEqual(["app:bizsnap.platform:notify.send"]);
  });

  it("puts things back when a deployment fails", async () => {
    await install("acme.crm", { version: "1.0.0", secrets: { "acme.crm.web": { API_KEY: "k" } } });
    const active = h.rootstock.apps.get("acme.crm.web")!.active;
    const grantBefore = h.rootstock.apps.get("acme.crm.web")!.grant!.revision;
    await upload(crm("1.2.0", { code: "export default {}" }));
    h.rootstock.failing.add("acme.crm.web");
    const { job } = await install("acme.crm", { version: "1.2.0" });
    expect(job.status).toBe("compensated");
    expect(job.steps.find((s: { name: string }) => s.name === "deploy").error.code).toBe("E_DEPLOY_FAILED");
    expect(job.steps.at(-1)).toMatchObject({ name: "undo", appId: "acme.crm.web", status: "done" });
    const a = h.rootstock.apps.get("acme.crm.web")!;
    expect(a.active).toBe(active);
    expect(a.grant!.revision).toBeGreaterThan(grantBefore);
    const pkgs = await h.request("/api/admin/packages", { cookie: root });
    expect(pkgs.json.items[0].installed).toMatchObject({ version: "1.0.0", status: "installed" });
  });

  it("does not switch to a package its grant does not cover", async () => {
    h.rootstock.missing.set("acme.crm.web", { app: [{ resource: "app:bizsnap.platform", access: ["notify.send"] }], delegate: [], offline: false, egress: [], public: [] });
    const { job } = await install("acme.crm", { version: "1.0.0", secrets: { "acme.crm.web": { API_KEY: "k" } } });
    expect(job.status).toBe("compensated");
    expect(job.steps.find((s: { name: string }) => s.name === "deploy").error.code).toBe("E_SCOPE_NOT_GRANTED");
    expect(h.rootstock.apps.get("acme.crm.web")!.active).toBeNull();
  });

  it("removes a new install that fails", async () => {
    h.rootstock.failing.add("acme.crm.web");
    const { job } = await install("acme.crm", { version: "1.0.0", secrets: { "acme.crm.web": { API_KEY: "k" } } });
    expect(job.status).toBe("compensated");
    expect(h.rootstock.apps.get("acme.crm.web")!.grant).toBeUndefined();
    expect((await h.request("/api/admin/packages", { cookie: root })).json.items[0].installed).toBeUndefined();
  });

  it("uninstalls", async () => {
    await install("acme.crm", { version: "1.0.0", secrets: { "acme.crm.web": { API_KEY: "k" } } });
    const r = await h.request("/api/admin/packages/acme.crm?purge=true", { method: "DELETE", cookie: root });
    expect(r.status).toBe(202);
    await h.settle();
    const j = (await h.request(`/api/admin/jobs/${r.json.id}`, { cookie: root })).json;
    expect(j.status).toBe("succeeded");
    expect(h.rootstock.apps.get("acme.crm.web")!.active).toBeNull();
    expect(h.rootstock.last(/\/v1\/apps\/acme.crm.web\/data$/)!.method).toBe("DELETE");
    const cat = await h.request("/api/catalog", { cookie: root });
    expect(cat.json).toEqual({ revision: 2, packages: [] });
  });

  it("runs one job at a time", async () => {
    await h.env.DB.prepare("INSERT INTO jobs (tenant_id, id, package_id, version, kind, status, started_at, updated_at) VALUES ('acme', 'x', 'acme.crm', '1.0.0', 'install', 'running', ?, ?)").bind(Date.now(), Date.now()).run();
    const r = await h.request("/api/admin/packages/acme.crm/install", { body: { version: "1.0.0", secrets: { "acme.crm.web": { API_KEY: "k" } } }, cookie: root });
    expect(r.status).toBe(409);
  });
});

describe("packages of several apps", () => {
  it("lets the apps of a package call each other for users", async () => {
    const zip = bizsnapPackage({ id: "acme.erp", version: "1.0.0", name: "ERP", apps: [{ id: "acme.erp.orders" }, { id: "acme.erp.stock" }], routes: [{ path: "/erp", app: "acme.erp.orders" }] });
    expect((await upload(zip)).status).toBe(201);
    const { job } = await install("acme.erp", { version: "1.0.0" });
    expect(job.status).toBe("succeeded");
    expect(job.steps.map((s: { name: string; appId?: string }) => [s.name, s.appId ?? ""].join(" ").trim())).toEqual(["resources acme.erp.orders", "upload acme.erp.orders", "resources acme.erp.stock", "upload acme.erp.stock", "switch", "catalog"]);
    // Both switched together, in one deployment group, which wrote their grants.
    const group = h.rootstock.groups.get(job.steps.find((s: { name: string }) => s.name === "switch").group)!;
    expect(group.items.map((i) => i.appId)).toEqual(["acme.erp.orders", "acme.erp.stock"]);
    expect(group.items.map((i) => i.deployment)).toEqual([h.rootstock.apps.get("acme.erp.orders")!.active, h.rootstock.apps.get("acme.erp.stock")!.active]);
    expect(h.rootstock.apps.get("acme.erp.orders")!.grant!.delegate).toEqual([{ resource: "app:acme.erp.stock", access: ["*"] }, { resource: "app:bizsnap.platform", access: ["audit.write"] }]);
    expect(h.rootstock.apps.get("acme.erp.stock")!.grant!.delegate).toEqual([{ resource: "app:acme.erp.orders", access: ["*"] }, { resource: "app:bizsnap.platform", access: ["audit.write"] }]);
    // Users are not asked for them.
    expect((await h.request("/api/permissions?app=acme.erp.orders", { cookie: root })).json.requested).toEqual([]);
    await h.request("/api/rootstock-token", { body: { azp: "acme.erp.orders", target: "acme.erp.orders" }, cookie: root });
    const form = h.rootstock.last("/v1/token")!.body as { subject_token: string };
    expect(JSON.parse(Buffer.from(form.subject_token.split(".")[1]!, "base64url").toString()).scope).toBe("app:acme.erp.orders:* app:acme.erp.stock:* app:bizsnap.platform:audit.write");
  });
});

describe("packages of several apps, failing", () => {
  const erp = (version: string) => bizsnapPackage({ id: "acme.erp", version, name: "ERP", apps: [{ id: "acme.erp.orders" }, { id: "acme.erp.stock" }], routes: [{ path: "/erp", app: "acme.erp.orders" }] });

  it("switches none of the apps when one fails", async () => {
    await upload(erp("1.0.0"));
    await install("acme.erp", { version: "1.0.0" });
    const before = ["acme.erp.orders", "acme.erp.stock"].map((id) => h.rootstock.apps.get(id)!.active);
    await upload(erp("1.1.0"));
    h.rootstock.failing.add("acme.erp.stock");
    const { job } = await install("acme.erp", { version: "1.1.0" });
    expect(job.status).toBe("compensated");
    expect(job.steps.find((s: { name: string }) => s.name === "switch")).toMatchObject({ status: "failed", error: { code: "E_DEPLOY_FAILED" } });
    expect(["acme.erp.orders", "acme.erp.stock"].map((id) => h.rootstock.apps.get(id)!.active)).toEqual(before);
    expect((await h.request("/api/admin/packages", { cookie: root })).json.items[0].installed).toMatchObject({ version: "1.0.0", status: "installed" });
  });

  it("switches the whole group back when a later step fails", async () => {
    await upload(bizsnapPackage({ id: "acme.erp", version: "1.0.0", name: "ERP", apps: [{ id: "acme.erp.orders" }, { id: "acme.erp.stock" }, { id: "acme.erp.legacy" }], routes: [{ path: "/erp", app: "acme.erp.orders" }] }));
    await install("acme.erp", { version: "1.0.0" });
    const before = ["acme.erp.orders", "acme.erp.stock"].map((id) => h.rootstock.apps.get(id)!.active);
    await upload(erp("1.1.0"));
    h.rootstock.refused.add("DELETE /v1/apps/acme.erp.legacy");
    const { job } = await install("acme.erp", { version: "1.1.0" });
    expect(job.status).toBe("compensated");
    expect(job.steps.find((s: { name: string }) => s.name === "switch").status).toBe("done");
    expect(job.steps.find((s: { name: string }) => s.name === "remove").status).toBe("failed");
    expect(job.steps.find((s: { name: string; appId?: string }) => s.name === "switchBack")).toMatchObject({ status: "done" });
    const back = [...h.rootstock.groups.values()].find((g) => g.rollbackOf)!;
    expect(back.rollbackOf).toBe(job.steps.find((s: { name: string }) => s.name === "switch").group);
    const digests = ["acme.erp.orders", "acme.erp.stock"].map((id) => {
      const a = h.rootstock.apps.get(id)!;
      return a.deployments.find((d) => d.id === a.active)!.digest;
    });
    expect(digests).toEqual(["acme.erp.orders", "acme.erp.stock"].map((id, i) => h.rootstock.apps.get(id)!.deployments.find((d) => d.id === before[i])!.digest));
  });

  it("stops before switching when a grant does not cover its package", async () => {
    await upload(erp("1.0.0"));
    h.rootstock.missing.set("acme.erp.stock", { app: [], delegate: [], offline: false, egress: ["api.example.com"], public: [] });
    const { job } = await install("acme.erp", { version: "1.0.0" });
    expect(job.status).toBe("compensated");
    // The group refuses it before anything begins.
    expect(job.steps.find((s: { name: string }) => s.name === "switch")).toMatchObject({ status: "failed", error: { code: "E_SCOPE_NOT_GRANTED" } });
    expect(h.rootstock.last("/v1/deployment-groups")!.body).toMatchObject({ items: [{ appId: "acme.erp.orders", requireGrant: true, grant: { ifMatch: 0 } }, { appId: "acme.erp.stock", requireGrant: true }] });
    expect(h.rootstock.groups.size).toBe(0);
    expect(h.rootstock.apps.get("acme.erp.orders")!.grant).toBeUndefined();
  });
});

describe("dependencies", () => {
  it("blocks a package whose dependency is missing, and opens exported scopes once it is there", async () => {
    const reports = () =>
      bizsnapPackage({
        id: "acme.reports",
        version: "1.0.0",
        name: "Reports",
        requires: { packages: { "acme.crm": "^1.0.0" } },
        apps: [{ id: "acme.reports.web", requests: { app: ["app:acme.crm.web:deals.read", "app:acme.crm.web:deals.write"] } }],
        routes: [{ path: "/reports", app: "acme.reports.web" }],
      });
    const r = await upload(reports());
    expect(r.json.plan.blocking).toEqual(["needs acme.crm ^1.0.0, which is not installed"]);
    await upload(crm());
    await install("acme.crm", { version: "1.0.0", secrets: { "acme.crm.web": { API_KEY: "k" } } });
    const plan = (await h.request("/api/admin/packages/acme.reports/plan?version=1.0.0", { cookie: root })).json;
    expect(plan.blocking).toEqual([]);
    expect(plan.appPermissions.map((p: { permission: string }) => p.permission)).toEqual(["app:acme.crm.web:deals.read"]);
    expect(plan.needsApproval.map((p: { permission: string }) => p.permission)).toEqual(["app:acme.crm.web:deals.write"]);
  });

  it("refuses routes another package binds", async () => {
    await upload(crm());
    await install("acme.crm", { version: "1.0.0", secrets: { "acme.crm.web": { API_KEY: "k" } } });
    const other = bizsnapPackage({ id: "beta.crm", version: "1.0.0", name: "Other", apps: [{ id: "beta.crm.web" }], routes: [{ path: "/crm/x", app: "beta.crm.web" }] });
    expect((await upload(other)).json.plan.blocking).toEqual(["route /crm/x overlaps a route of acme.crm"]);
  });
});
