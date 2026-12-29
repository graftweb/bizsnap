import { describe, expect, it } from "vitest";
import { ceiling, compress, effectiveDelegation, hasPermission, meet, toRootstockPermissions, unavailableDelegation } from "../src/rbac.js";

const CRM = "acme.crm.web";
const delegation = (o: Partial<{ requested: string[]; preTrusted: string[]; consented: string[] }> = {}) => ({ requested: [], preTrusted: [], consented: [], ...o });

describe("rbac", () => {
  it("meets a wildcard with narrower grants", () => {
    expect(meet("app:x.y:*", ["app:x.y:read", "app:z.w:read"])).toEqual(["app:x.y:read"]);
    expect(meet("app:x.y:read", ["*"])).toEqual(["app:x.y:read"]);
    expect(meet("host:users.read", ["app:x.y:*"])).toEqual([]);
  });

  it("compresses covered entries", () => {
    expect(compress(["app:a.b:x", "app:a.b:*", "host:y", "host:y"])).toEqual(["app:a.b:*", "host:y"]);
  });

  it("gives an app its own functions by role, nothing else without trust", () => {
    const d = delegation({ requested: ["app:bizsnap.platform:notify.send", "host:users.read"] });
    expect(ceiling({ rbac: [`app:${CRM}:*`], target: CRM, azp: CRM, delegation: d })).toEqual([`app:${CRM}:*`, "app:bizsnap.platform:audit.write"]);
    expect(ceiling({ rbac: [], target: CRM, azp: CRM, delegation: d })).toEqual([]);
  });

  it("adds delegated permissions an administrator or the user allowed", () => {
    const d = delegation({ requested: ["app:bizsnap.platform:notify.send", "host:users.read", "app:acme.md.web:customers.read"], preTrusted: ["host:users.read"], consented: ["app:bizsnap.platform:notify.send", "app:acme.md.web:customers.read"] });
    // customers.read is not allowed by the user's roles, so neither consent nor trust gives it.
    expect(ceiling({ rbac: [`app:${CRM}:deals.read`], target: CRM, azp: CRM, delegation: d })).toEqual([`app:${CRM}:deals.read`, "app:bizsnap.platform:audit.write", "app:bizsnap.platform:notify.send", "host:users.read"]);
    expect(unavailableDelegation([`app:${CRM}:deals.read`], d.requested)).toEqual(["app:acme.md.web:customers.read"]);
  });

  it("does not give a front end another app's functions without delegation", () => {
    const d = delegation({ requested: ["app:acme.md.web:customers.read"] });
    expect(ceiling({ rbac: ["*"], target: "acme.md.web", azp: CRM, delegation: d })).toEqual([]);
    expect(ceiling({ rbac: ["*"], target: "acme.md.web", azp: CRM, delegation: { ...d, consented: ["app:acme.md.web:customers.read"] } })).toEqual(["app:acme.md.web:customers.read", "app:bizsnap.platform:audit.write"]);
  });

  it("narrows a requested wildcard to what was allowed", () => {
    const d = delegation({ requested: ["app:acme.md.web:*"], consented: ["app:acme.md.web:customers.read"] });
    expect(effectiveDelegation(["*"], d)).toEqual(["app:acme.md.web:customers.read"]);
    expect(hasPermission(["*"], CRM, "app:acme.md.web:customers.read", d)).toBe(true);
    expect(hasPermission(["*"], CRM, "app:acme.md.web:customers.write", d)).toBe(false);
    expect(hasPermission([`app:${CRM}:*`], CRM, `app:${CRM}:deals.write`, d)).toBe(true);
  });

  it("gives every app the business audit for its users, without asking", () => {
    expect(hasPermission([], CRM, "app:bizsnap.platform:audit.write", delegation())).toBe(true);
    expect(hasPermission([], CRM, "app:bizsnap.platform:notify.send", delegation())).toBe(false);
  });

  it("lets the Shell call an app with the user's roles only", () => {
    expect(ceiling({ rbac: [], target: "bizsnap.platform", delegation: delegation() })).toEqual(["app:bizsnap.platform:audit.write", "app:bizsnap.platform:inbox.read", "app:bizsnap.platform:notify.send", "app:bizsnap.platform:prefs.self"]);
  });

  it("converts names to Rootstock permissions", () => {
    expect(toRootstockPermissions(["app:a.b:x", "app:a.b:y", "host:users.read"])).toEqual([
      { resource: "app:a.b", access: ["x", "y"] },
      { resource: "host:users.read", access: ["call"] },
    ]);
  });
});
