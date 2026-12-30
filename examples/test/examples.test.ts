// The example packages against the platform's own rules: the Host's install plan and the Shell's rule for calls
// between apps. The packages are built in memory from their manifests (the code does not matter here).
import { readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { checkPackage, type BizSnapManifest, type CheckedApp } from "@bizsnap/manifest";
import { plan, toGrant, type InstalledPackage } from "../../services/host/src/packages/plan";
import { indexCatalog } from "../../apps/shell/src/catalog";
import { appMayReach } from "../../apps/shell/src/graft/policy";

const read = (example: string, file: string) => JSON.parse(readFileSync(new URL("../" + example + "/" + file, import.meta.url), "utf8"));
const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));

/** An example as a checked package; change() may edit its rootstock.json first. */
async function example(name: string, change?: (rootstock: any) => void) {
  const manifest = read(name, "bizsnap.json") as BizSnapManifest;
  const rootstock = read(name, "server/rootstock.json");
  change?.(rootstock);
  const files = new Map<string, Uint8Array>([["bizsnap.json", strToU8(JSON.stringify(manifest))]]);
  for (const a of manifest.apps) {
    if (a.graft) files.set(a.graft, zip({ "graft.json": JSON.stringify(read(name, "public/graft.json")), "index.html": "<!doctype html>" }));
    if (a.rootstock) files.set(a.rootstock, zip({ "rootstock.json": JSON.stringify(rootstock), "worker/index.js": "export default {}" }));
  }
  const r = await checkPackage(files);
  expect(r.issues.filter((i) => i.severity === "error")).toEqual([]);
  return r as { manifest: BizSnapManifest; apps: CheckedApp[]; issues: typeof r.issues };
}

const installed = (m: BizSnapManifest): InstalledPackage => ({ id: m.id, version: m.version, manifest: m });

describe("installing the sales report next to the CRM", () => {
  it("needs the CRM", async () => {
    const report = await example("sales-report");
    const p = plan({ ...report, installed: [] });
    expect(p.missingDependencies).toEqual([{ id: "acme.crm", range: "^0.1.0" }]);
  });

  it("may be given the scope the CRM exports without an administrator, the CRM's database only with one", async () => {
    const crm = await example("crm");
    const report = await example("sales-report");
    const p = plan({ ...report, installed: [installed(crm.manifest)] });
    expect(p.missingDependencies).toEqual([]);
    // Reading the CRM's database gives every row of it, whatever it exports: an administrator decides.
    expect(p.needsApproval.map((n) => [n.permission, n.kind])).toEqual([["infra:sql:acme.crm.web/DB#r", "app"]]);
    expect(p.resources).toEqual([]);
    // Rootstock puts the binding in env only for "r" itself.
    expect(toGrant(["infra:sql:acme.crm.web/DB#r"])).toEqual([{ resource: "infra:sql:acme.crm.web/DB", access: ["r"] }]);
    expect(p.delegated.map((d) => [d.permission, d.preTrustable])).toEqual([["app:acme.crm.web:crm.read", true]]);
    expect(p.blocking).toEqual([]);
  });

  it("needs an administrator for a scope the CRM does not export", async () => {
    const crm = await example("crm");
    const report = await example("sales-report", (r) => r.auth.requests.delegate.push("app:acme.crm.web:crm.write"));
    const p = plan({ ...report, installed: [installed(crm.manifest)] });
    expect(p.needsApproval.map((n) => n.permission)).toEqual(["infra:sql:acme.crm.web/DB#r", "app:acme.crm.web:crm.write"]);
    expect(p.delegated.find((d) => d.permission === "app:acme.crm.web:crm.write")?.preTrustable).toBe(false);
  });

  it("does not make the CRM's own platform permissions need an administrator", async () => {
    const crm = await example("crm");
    const p = plan({ ...crm, installed: [] });
    expect(p.needsApproval).toEqual([]);
    expect(p.delegated.every((d) => d.preTrustable)).toBe(true);
  });
});

describe("the Shell's rule for calls between apps", () => {
  it("lets the report reach the CRM, not the other way round", async () => {
    const pkg = (m: BizSnapManifest) => ({
      id: m.id,
      version: m.version,
      name: m.name,
      ...(m.requires ? { requires: m.requires } : {}),
      apps: m.apps.map((a) => ({ appId: a.id, version: m.version, contentHash: a.id, url: "/" + a.id, hasBackend: !!a.rootstock })),
      routes: m.routes ?? [],
      widgets: m.widgets ?? [],
      shortcuts: m.shortcuts ?? [],
    });
    const index = indexCatalog({ revision: 1, packages: [pkg((await example("crm")).manifest), pkg((await example("sales-report")).manifest)] });
    expect(appMayReach(index, "acme.sales-report.web", "acme.crm.web")).toBe(true);
    expect(appMayReach(index, "acme.crm.web", "acme.sales-report.web")).toBe(false);
  });
});
