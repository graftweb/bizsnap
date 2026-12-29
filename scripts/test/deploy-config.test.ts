import { describe, expect, it } from "vitest";
import { parseJsonc, resolveConfig, secretsToSet, wranglerConfig } from "../deploy/config.mjs";

const base = parseJsonc(`{
  // a comment
  "name": "bizsnap-host", /* another */
  "d1_databases": [{ "binding": "DB", "database_name": "x", "database_id": "0", "migrations_dir": "migrations" }],
  "r2_buckets": [{ "binding": "PACKAGES", "bucket_name": "y" }],
  "rules": [{ "type": "Data", "globs": ["**/*.rootstock"] }],
  "vars": { "TENANT_MODE": "header", "DEFAULT_TENANT": "dev", },
}`);

describe("deploy configuration", () => {
  it("reads wrangler.jsonc, comment markers in strings included", () => {
    expect(base.rules[0].globs).toEqual(["**/*.rootstock"]);
    expect(base.vars).toEqual({ TENANT_MODE: "header", DEFAULT_TENANT: "dev" });
  });

  it("makes a SaaS deployment from environment variables alone", () => {
    const c = resolveConfig("prod", {}, { BIZSNAP_BASE_DOMAIN: "BizSnap.Example.com", BIZSNAP_ROOTSTOCK_URL: "https://rs.example.com/", CLOUDFLARE_ACCOUNT_ID: "acc" });
    expect(c).toMatchObject({ tenantMode: "subdomain", workerName: "bizsnap-host-prod", d1Name: "bizsnap-host-prod", r2Bucket: "bizsnap-host-prod-packages", issuerBase: "https://bizsnap.example.com", opsUrl: "https://ops.bizsnap.example.com" });
    expect(c.tenantUrl("acme")).toBe("https://acme.bizsnap.example.com");
    const w = wranglerConfig(base, c, "d1-id");
    expect(w).toMatchObject({ name: "bizsnap-host-prod", account_id: "acc", workers_dev: false, routes: [{ pattern: "*.bizsnap.example.com/*", zone_name: "bizsnap.example.com" }] });
    expect(w.d1_databases[0]).toEqual({ binding: "DB", database_name: "bizsnap-host-prod", database_id: "d1-id", migrations_dir: "migrations" });
    expect(w.r2_buckets[0].bucket_name).toBe("bizsnap-host-prod-packages");
    expect(w.vars).toEqual({ TENANT_MODE: "subdomain", BASE_DOMAIN: "bizsnap.example.com", ROOTSTOCK_URL: "https://rs.example.com", ISSUER_BASE: "https://bizsnap.example.com", GRAFT_RUNTIME_ORIGIN: "https://{app}.graftrun.top" });
    expect(base.name).toBe("bizsnap-host");
  });

  it("lets environment variables override the file", () => {
    const c = resolveConfig("prod", { baseDomain: "a.example.com", rootstockUrl: "https://rs.example.com", workerName: "w1", vars: { X: "1" } }, { BIZSNAP_WORKER_NAME: "w2", BIZSNAP_VARS: '{"Y":"2"}' });
    expect(c.workerName).toBe("w2");
    expect(c.vars).toEqual({ X: "1", Y: "2" });
  });

  it("deploys one company to workers.dev or its own domain", () => {
    const env = { BIZSNAP_ROOTSTOCK_URL: "https://rs.example.com", BIZSNAP_DEFAULT_TENANT: "acme" };
    const dev = resolveConfig("staging", {}, { ...env, BIZSNAP_PUBLIC_URL: "https://bizsnap-host-staging.acct.workers.dev/" });
    expect(dev).toMatchObject({ tenantMode: "single", workersDev: true, routes: [], publicUrl: "https://bizsnap-host-staging.acct.workers.dev", issuerBase: "https://bizsnap-host-staging.acct.workers.dev" });
    expect(wranglerConfig(base, dev, "id").vars).toMatchObject({ TENANT_MODE: "single", DEFAULT_TENANT: "acme", PUBLIC_URL: "https://bizsnap-host-staging.acct.workers.dev" });
    const own = resolveConfig("prod", {}, { ...env, BIZSNAP_PUBLIC_URL: "https://erp.acme.com", BIZSNAP_ROOTSTOCK_SERVICE: "rootstock" });
    const w = wranglerConfig(base, own, "id");
    expect(w).toMatchObject({ workers_dev: false, routes: [{ pattern: "erp.acme.com", custom_domain: true }], services: [{ binding: "ROOTSTOCK", service: "rootstock" }] });
  });

  it("runs a preview in header mode only when asked, and never for production", () => {
    const env = { BIZSNAP_TENANT_MODE: "header", BIZSNAP_ROOTSTOCK_URL: "https://rs.example.com", BIZSNAP_DEFAULT_TENANT: "acme", BIZSNAP_PUBLIC_URL: "https://bizsnap-host-staging.acct.workers.dev" };
    const c = resolveConfig("staging", {}, env);
    expect(c).toMatchObject({ tenantMode: "header", tenantHeader: true, workersDev: true, opsUrl: "https://bizsnap-host-staging.acct.workers.dev" });
    expect(wranglerConfig(base, c, "id").vars).toMatchObject({ TENANT_MODE: "header", ALLOW_HEADER_TENANT: "1", DEFAULT_TENANT: "acme", GRAFT_RUNTIME_ORIGIN: "https://{app}.graftrun.top" });
    expect(() => resolveConfig("prod", {}, { ...env, BIZSNAP_PUBLIC_URL: "https://bizsnap-host-prod.acct.workers.dev" })).toThrow(/for previews/);
    expect(wranglerConfig(base, resolveConfig("prod", {}, { BIZSNAP_BASE_DOMAIN: "b.example.com", BIZSNAP_ROOTSTOCK_URL: "https://rs.example.com" }), "id").vars.ALLOW_HEADER_TENANT).toBeUndefined();
  });

  it("turns on Smart Placement for production unless told otherwise", () => {
    const env = { BIZSNAP_BASE_DOMAIN: "b.example.com", BIZSNAP_ROOTSTOCK_URL: "https://rs.example.com" };
    expect(wranglerConfig(base, resolveConfig("prod", {}, env), "id").placement).toEqual({ mode: "smart" });
    expect(wranglerConfig(base, resolveConfig("prod", { placement: "off" }, env), "id").placement).toBeUndefined();
    expect(wranglerConfig(base, resolveConfig("staging", {}, env), "id").placement).toBeUndefined();
    expect(wranglerConfig(base, resolveConfig("staging", {}, { ...env, BIZSNAP_PLACEMENT: "smart" }), "id").placement).toEqual({ mode: "smart" });
    expect(() => resolveConfig("prod", {}, { ...env, BIZSNAP_PLACEMENT: "near" })).toThrow(/placement must be/);
  });

  it("gives the Worker the location hint of new tenants, when one is set", () => {
    const env = { BIZSNAP_BASE_DOMAIN: "b.example.com", BIZSNAP_ROOTSTOCK_URL: "https://rs.example.com" };
    expect(wranglerConfig(base, resolveConfig("prod", {}, env), "id").vars.DEFAULT_TENANT_LOCATION).toBeUndefined();
    expect(wranglerConfig(base, resolveConfig("prod", { defaultTenantLocation: "weur" }, env), "id").vars.DEFAULT_TENANT_LOCATION).toBe("weur");
    expect(wranglerConfig(base, resolveConfig("prod", { defaultTenantLocation: "weur" }, { ...env, BIZSNAP_DEFAULT_TENANT_LOCATION: "apac" }), "id").vars.DEFAULT_TENANT_LOCATION).toBe("apac");
    expect(() => resolveConfig("prod", {}, { ...env, BIZSNAP_DEFAULT_TENANT_LOCATION: "asia" })).toThrow(/defaultTenantLocation must be one of/);
  });

  it("lists every problem", () => {
    expect(() => resolveConfig("Prod", {}, { BIZSNAP_TENANT_MODE: "single", BIZSNAP_PUBLIC_URL: "http://erp.acme.com" })).toThrow(/name must be[\s\S]*Rootstock gateway is missing[\s\S]*tenant id[\s\S]*must be https/);
    expect(() => resolveConfig("x", {}, { BIZSNAP_ROOTSTOCK_URL: "https://rs.example.com", BIZSNAP_DEFAULT_TENANT: "a", BIZSNAP_PUBLIC_URL: "https://other.acct.workers.dev" })).toThrow(/not the workers.dev address/);
  });

  it("uploads missing secrets, and never replaces the key encryption key", () => {
    const env = { OPERATOR_KEY: "op", ROOTSTOCK_OPERATOR_KEY: "rs", KEY_ENCRYPTION_KEY: "k".repeat(40) };
    expect(secretsToSet([], env)).toEqual(env);
    expect(secretsToSet(["OPERATOR_KEY", "ROOTSTOCK_OPERATOR_KEY", "KEY_ENCRYPTION_KEY"], env)).toEqual({});
    expect(secretsToSet(["OPERATOR_KEY", "ROOTSTOCK_OPERATOR_KEY", "KEY_ENCRYPTION_KEY"], env, { update: true })).toEqual({ OPERATOR_KEY: "op", ROOTSTOCK_OPERATOR_KEY: "rs" });
    expect(() => secretsToSet(["OPERATOR_KEY"], { KEY_ENCRYPTION_KEY: "short" })).toThrow(/ROOTSTOCK_OPERATOR_KEY is not set[\s\S]*at least 32/);
  });
});
