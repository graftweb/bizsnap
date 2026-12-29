import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { checkPackage as checkGraftPackage } from "@graftweb/pack";
import { checkPackage, isSafePath, MAX_PACKAGE_BYTES, pack, sha256Digest, unpack, UnpackError, validateManifest, type BizSnapManifest } from "@bizsnap/manifest";

const base = (): BizSnapManifest => ({
  bizsnap: 1,
  id: "acme.crm",
  version: "1.2.0",
  name: { "zh-CN": "客户管理", en: "CRM" },
  apps: [{ id: "acme.crm.web", graft: "apps/acme.crm.web.graft", rootstock: "backends/acme.crm.web.rootstock" }],
  routes: [{ path: "/crm", app: "acme.crm.web" }],
  widgets: [{ id: "pipeline", app: "acme.crm.web", route: "/widgets/pipeline", title: "Pipeline", size: { default: [4, 3], min: [3, 2], max: [12, 6] } }],
  shortcuts: [{ id: "new-deal", title: "New deal", path: "/crm/deals/new?from=apps" }],
  delegated: { "app:bizsnap.platform:notify.send": { reason: "Tell owners when a deal changes" } },
  exports: { scopes: ["app:acme.crm.web:deals.read"] },
  roles: { "crm.user": { permissions: ["app:acme.crm.web:deals.read", "app:acme.crm.web:deals.write"] } },
});

const codes = (m: unknown) => validateManifest(m).issues.map((i) => i.code);

describe("validateManifest", () => {
  it("accepts a complete manifest", () => {
    const r = validateManifest(base());
    expect(r.issues).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it("requires app ids under the package id", () => {
    const m = base();
    m.apps[0]!.id = "other.web";
    expect(codes(m)).toContain("prefix");
  });

  it("refuses reserved, overlapping and malformed routes", () => {
    const m = base();
    m.routes = [{ path: "/admin", app: "acme.crm.web" }];
    expect(codes(m)).toContain("reserved");
    m.routes = [{ path: "/crm", app: "acme.crm.web" }, { path: "/crm/deals", app: "acme.crm.web" }];
    expect(codes(m)).toContain("route-overlap");
    m.routes = [{ path: "/CRM", app: "acme.crm.web" }];
    expect(codes(m)).toContain("route-path");
  });

  it("refuses references to unknown apps", () => {
    const m = base();
    m.widgets![0]!.app = "acme.crm.nope";
    expect(codes(m)).toContain("unknown-app");
  });

  it("checks widget sizes", () => {
    const m = base();
    m.widgets![0]!.size = { default: [2, 2], min: [3, 2] };
    expect(codes(m)).toContain("size-order");
    m.widgets![0]!.size = { default: [13, 2] };
    expect(codes(m)).toContain("size");
  });

  it("keeps shortcuts below the package's routes", () => {
    const m = base();
    m.shortcuts![0]!.path = "/finance";
    expect(codes(m)).toContain("outside-routes");
  });

  it("checks permission names", () => {
    const m = base();
    m.roles = { "crm.user": { permissions: ["deals.read"] } };
    expect(codes(m)).toContain("permission");
  });

  it("only exports scopes of its own apps", () => {
    const m = base();
    m.exports = { scopes: ["app:acme.other:x"] };
    expect(codes(m)).toContain("foreign-scope");
  });

  it("warns about delegation to packages it does not require", () => {
    const m = base();
    m.delegated = { "app:acme.masterdata.web:customers.read": { reason: "Read customers" } };
    expect(validateManifest(m).ok).toBe(true);
    expect(codes(m)).toContain("undeclared-dependency");
    m.requires = { packages: { "acme.masterdata": "^2" } };
    expect(codes(m)).not.toContain("undeclared-dependency");
  });

  it("describes its own scopes, in people's languages", () => {
    const m = base();
    m.scopes = { "app:acme.crm.web:deals.read": { description: { "zh-CN": "查看商机", en: "Read deals" } } };
    expect(validateManifest(m).issues).toEqual([]);
    m.scopes = { "app:acme.other.web:x": { description: "X" }, "app:acme.crm.web:*": { description: "All" } };
    expect(codes(m)).toEqual(["foreign-scope", "permission"]);
    expect(validateManifest({ ...base(), scopes: { "app:acme.crm.web:deals.read": {} } }).ok).toBe(false);
  });

  it("checks that named files exist", () => {
    const r = validateManifest(base(), { files: ["bizsnap.json"] });
    expect(r.issues.filter((i) => i.code === "missing-file").map((i) => i.path)).toEqual(["apps[0].graft", "apps[0].rootstock"]);
  });

  it("warns about unknown fields", () => {
    expect(validateManifest({ ...base(), extra: 1 }).issues).toMatchObject([{ severity: "warning", code: "unknown-field" }]);
  });
});

const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
const graftPkg = (bindable = true) =>
  zip({ "graft.json": JSON.stringify({ graft: 1, id: "acme.crm.web", version: "1.2.0", routing: { bindable } }), "index.html": "<!doctype html>" });
const rootstockPkg = () =>
  zip({
    "rootstock.json": JSON.stringify({
      rootstock: 1, id: "acme.crm.web", version: "1.2.0", compatibilityDate: "2026-12-01",
      auth: { scopes: { "deals.read": { description: "Read deals" }, "deals.write": { description: "Change deals" } }, requests: { delegate: ["app:bizsnap.platform:notify.send"] } },
    }),
    "worker/index.js": "export default {}",
  });

const files = (m: BizSnapManifest, graft = graftPkg()) =>
  new Map<string, Uint8Array>([
    ["bizsnap.json", strToU8(JSON.stringify(m))],
    ["apps/acme.crm.web.graft", graft],
    ["backends/acme.crm.web.rootstock", rootstockPkg()],
  ]);

describe("checkPackage", () => {
  it("accepts a consistent package and reads its apps", async () => {
    const r = await checkPackage(pack(files(base())));
    expect(r.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.apps[0]).toMatchObject({ id: "acme.crm.web", rootstock: { scopes: ["deals.read", "deals.write"], delegate: ["app:bizsnap.platform:notify.send"] } });
  });

  it("needs bindable front ends for routes and widgets", async () => {
    const r = await checkPackage(files(base(), graftPkg(false)));
    expect(r.ok).toBe(false);
    expect(r.issues.map((i) => i.code)).toContain("not-bindable");
  });

  it("checks exports and delegation against the backend", async () => {
    const m = base();
    m.exports = { scopes: ["app:acme.crm.web:deals.delete"] };
    m.delegated = { "host:users.read": { reason: "Pick an owner" } };
    const r = await checkPackage(files(m));
    expect(r.issues.map((i) => i.code)).toEqual(expect.arrayContaining(["unknown-scope", "not-requested", "no-reason"]));
  });

  it("checks source digests", async () => {
    const m = base();
    const src = strToU8("source");
    m.apps[0]!.source = { path: "source/web.zip", digest: await sha256Digest(src) };
    const f = files(m);
    f.set("source/web.zip", src);
    expect((await checkPackage(f)).ok).toBe(true);
    f.set("source/web.zip", strToU8("changed"));
    expect((await checkPackage(f)).issues.map((i) => i.code)).toContain("digest-mismatch");
  });

  it("round-trips through pack and unpack", () => {
    const f = files(base());
    const back = unpack(pack(f));
    expect([...back.keys()].sort()).toEqual([...f.keys()].sort());
  });

  it("unpacks within limits", () => {
    // 4 MiB of zeros deflate to a few KiB.
    const bomb = zipSync({ "a.bin": new Uint8Array(4 * 1024 * 1024), "b.bin": new Uint8Array(4 * 1024 * 1024) });
    expect(bomb.byteLength).toBeLessThan(64 * 1024);
    expect(() => unpack(bomb, { maxEntries: 10, maxBytes: 6 * 1024 * 1024 })).toThrow(UnpackError);
    expect(unpack(bomb, { maxEntries: 10, maxBytes: 8 * 1024 * 1024 }).size).toBe(2);
    expect(() => unpack(zipSync({ a: strToU8("1"), b: strToU8("2"), c: strToU8("3") }), { maxEntries: 2, maxBytes: 100 })).toThrow(/more than 2 entries/);
  });

  it("refuses entry names that are not plain relative paths", () => {
    for (const bad of ["../x", "a/../../x", "/etc/passwd", "a\\b", "a//b", "./a", "a\u0000b"]) {
      expect(isSafePath(bad)).toBe(false);
      expect(() => unpack(zipSync({ [bad]: strToU8("x") }))).toThrow(UnpackError);
    }
    expect(isSafePath("assets/icons/a.svg")).toBe(true);
    expect(isSafePath("assets/")).toBe(true);
  });

  it("reports a nested front end that unpacks too large", async () => {
    const f = files(base());
    f.set("apps/acme.crm.web.graft", zipSync({ "graft.json": strToU8("{}"), "big.bin": new Uint8Array(65 * 1024 * 1024) }));
    const r = await checkPackage(f);
    expect(r.ok).toBe(false);
    expect(r.issues.find((i) => i.path.startsWith("apps/acme.crm.web.graft"))?.message).toMatch(/larger than/);
  });

  it("checks front ends as Graft imports them", async () => {
    const f = files(base());
    const graft = f.get("apps/acme.crm.web.graft")!;
    const ok = await checkPackage(f);
    const g = await checkGraftPackage(graft);
    expect(g.ok && ok.apps[0]?.graft).toMatchObject({ version: "1.2.0", contentHash: g.ok ? g.index.contentHash : "" });

    f.set("apps/acme.crm.web.graft", zip({ "graft.json": JSON.stringify({ graft: 1, id: "acme.crm.web", version: "1.2.0", routing: { bindable: true } }), "index.html": "<!doctype html>", "__graft/x.js": "" }));
    const r = await checkPackage(f);
    expect(r.ok).toBe(false);
    expect(r.issues).toContainEqual(expect.objectContaining({ severity: "error", path: "apps/acme.crm.web.graft:__graft/x.js", code: "path" }));
  });

  it("refuses a .bizsnap larger than the host accepts", async () => {
    const r = await checkPackage(new Uint8Array(MAX_PACKAGE_BYTES + 1));
    expect(r.ok).toBe(false);
    expect(r.issues.map((i) => i.code)).toEqual(["too-large"]);
  });
});
