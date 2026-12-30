import { beforeEach, describe, expect, it } from "vitest";
import { rootstockPackage } from "./fixtures.js";
import { createHarness } from "./harness.js";

const PASSWORD = "correct horse battery";
const OPERATOR = { authorization: "Bearer operator-key" };
const platformZip = rootstockPackage({ id: "bizsnap.platform", scopes: { "notify.send": {} } }, "1.0.0");
let h: ReturnType<typeof createHarness>;

beforeEach(() => {
  h = createHarness({ platformPackage: async () => platformZip });
});

const create = (id: string, extra: object = {}) =>
  h.request("/api/operator/tenants", { body: { id, name: "Acme", admin: { login: "root", name: "Root", password: PASSWORD, mustChangePassword: false }, ...extra }, headers: OPERATOR, origin: null });
const tenantPuts = (id: string) => h.rootstock.calls.filter((c) => c.method === "PUT" && c.path === "/v1/tenants/" + id);
const registered = (id: string) => h.rootstock.tenants.get(id) as { location?: { hint?: string } } & Record<string, unknown>;

describe("a tenant's location", () => {
  it("is registered with the tenant: the one asked for, else the deployment's default, else none", async () => {
    const none = await create("acme");
    expect(none.status).toBe(201);
    expect(none.json.location).toBeNull();
    expect(registered("acme")).not.toHaveProperty("location");

    h.env.DEFAULT_TENANT_LOCATION = "apac";
    const byDefault = await create("beta");
    expect(byDefault.json.location).toBe("apac");
    expect(registered("beta").location).toEqual({ hint: "apac" });

    expect((await create("gamma", { location: "weur" })).json.location).toBe("weur");
    expect(registered("gamma").location).toEqual({ hint: "weur" });
    expect((await create("delta", { location: null })).json.location).toBeNull();
    expect(registered("delta")).not.toHaveProperty("location");
  });

  it("refuses an unknown hint, in the request or the deployment, before registering anything", async () => {
    const r = await create("acme", { location: "mars" });
    expect(r.status).toBe(400);
    expect(r.json.error.detail.issues[0].path).toBe("location");
    h.env.DEFAULT_TENANT_LOCATION = "asia";
    const c = await create("acme");
    expect(c.status).toBe(500);
    expect(c.json.error.code).toBe("E_CONFIG");
    expect(tenantPuts("acme")).toHaveLength(0);
  });

  it("of an adopted tenant stays as it was, unless the request gives one", async () => {
    h.env.DEFAULT_TENANT_LOCATION = "apac";
    h.rootstock.tenants.set("beta", { tenantId: "beta", issuer: "https://preview.example/t/beta", location: { hint: "weur" } });
    const r = await create("beta", { adopt: true });
    expect(r.json.location).toBe("weur");
    expect(registered("beta").location).toEqual({ hint: "weur" });

    h.rootstock.tenants.set("gamma", { tenantId: "gamma", issuer: "https://preview.example/t/gamma" });
    expect((await create("gamma", { adopt: true })).json.location).toBeNull();
    expect(registered("gamma")).not.toHaveProperty("location");

    h.rootstock.tenants.set("delta", { tenantId: "delta", issuer: "https://preview.example/t/delta", location: { hint: "weur" } });
    expect((await create("delta", { adopt: true, location: "enam" })).json.location).toBe("enam");
    expect(registered("delta").location).toEqual({ hint: "enam" });
  });

  it("is kept when the platform app is deployed again", async () => {
    expect((await create("acme", { location: "apac" })).status).toBe(201);
    const before = tenantPuts("acme").length;
    const r = await h.request("/api/operator/tenants/acme/platform", { method: "POST", headers: OPERATOR, origin: null });
    expect(r.status).toBe(200);
    expect(tenantPuts("acme")).toHaveLength(before);
    expect(registered("acme").location).toEqual({ hint: "apac" });
  });

  it("can be read and changed by the operator, keeping the rest of the registration", async () => {
    expect((await create("acme")).status).toBe(201);
    const path = "/api/operator/tenants/acme/location";
    expect((await h.request(path, { headers: OPERATOR })).json).toEqual({ location: null });
    const { location: _, ...rest } = registered("acme");

    const r = await h.request(path, { method: "PUT", body: { location: "apac" }, headers: OPERATOR, origin: null });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ location: "apac", previous: null });
    expect(r.json.note).toMatch(/created from now on/);
    expect(registered("acme")).toEqual({ ...rest, location: { hint: "apac" } });
    expect((await h.request(path, { headers: OPERATOR })).json).toEqual({ location: "apac" });
    const audit = await h.env.DB.prepare("SELECT actor_type, data FROM audit WHERE tenant_id = 'acme' AND action = 'tenant.location'").first<{ actor_type: string; data: string }>();
    expect(audit!.actor_type).toBe("operator");
    expect(JSON.parse(audit!.data)).toEqual({ from: null, to: "apac" });

    // The same hint again changes nothing.
    const puts = tenantPuts("acme").length;
    expect((await h.request(path, { method: "PUT", body: { location: "apac" }, headers: OPERATOR, origin: null })).json).toMatchObject({ location: "apac", previous: "apac" });
    expect(tenantPuts("acme")).toHaveLength(puts);

    const cleared = await h.request(path, { method: "PUT", body: { location: null }, headers: OPERATOR, origin: null });
    expect(cleared.json).toMatchObject({ location: null, previous: "apac" });
    expect(registered("acme")).toEqual({ ...rest, location: {} });
    expect((await h.request(path, { headers: OPERATOR })).json).toEqual({ location: null });
  });

  it("is changed only with a valid hint, for a tenant of this host, with the operator key", async () => {
    expect((await create("acme")).status).toBe(201);
    const put = (body: unknown, id = "acme", headers: Record<string, string> = OPERATOR) => h.request(`/api/operator/tenants/${id}/location`, { method: "PUT", body, headers, origin: null });
    expect((await put({})).status).toBe(400);
    expect((await put({ location: "mars" })).status).toBe(400);
    expect((await put({ location: "apac" }, "nobody")).status).toBe(404);
    expect((await put({ location: "apac" }, "acme", {})).status).toBe(401);
    expect((await h.request("/api/operator/tenants/nobody/location", { headers: OPERATOR })).status).toBe(404);
    expect(registered("acme")).not.toHaveProperty("location");
  });
});

describe("a tenant's placement", () => {
  it("tells the operator where the platform app's data runs, or the apps asked for", async () => {
    expect((await create("acme", { location: "apac" })).status).toBe(201);
    const r = await h.request("/api/operator/tenants/acme/placement", { headers: OPERATOR });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ tenantId: "acme", hint: "apac", registry: "HKG", apps: { "bizsnap.platform": { DB: "HKG" } } });
    const two = await h.request("/api/operator/tenants/acme/placement?app=acme.crm.web&app=bizsnap.platform", { headers: OPERATOR });
    expect(Object.keys(two.json.apps)).toEqual(["acme.crm.web", "bizsnap.platform"]);
  });

  it("needs the operator key, a tenant of this host and app ids", async () => {
    expect((await create("acme")).status).toBe(201);
    expect((await h.request("/api/operator/tenants/acme/placement")).status).toBe(401);
    expect((await h.request("/api/operator/tenants/nobody/placement", { headers: OPERATOR })).status).toBe(404);
    expect((await h.request("/api/operator/tenants/acme/placement?app=../x", { headers: OPERATOR })).status).toBe(400);
  });
});
