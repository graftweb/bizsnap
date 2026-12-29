import { describe, expect, it } from "vitest";
import { Nav, Perm, SHELL_CONTRACTS, covers, permissionRequired, requiredPermissions } from "@bizsnap/sdk";

describe("contracts", () => {
  it("name methods under bizsnap.*", () => {
    expect(Nav.methods.open.name).toBe("bizsnap.nav.open");
    expect(Perm.events.changed.name).toBe("bizsnap.perm.changed");
    for (const c of SHELL_CONTRACTS) expect(c.namespace.startsWith("bizsnap.")).toBe(true);
  });
});

describe("permissions", () => {
  it("round-trips the permission-required body", () => {
    expect(requiredPermissions(permissionRequired(["host:users.read"]))).toEqual(["host:users.read"]);
    expect(requiredPermissions({ error: { code: "E_FORBIDDEN" } })).toBeUndefined();
    expect(requiredPermissions(null)).toBeUndefined();
  });

  it("matches wildcards", () => {
    expect(covers("app:acme.crm.web:*", "app:acme.crm.web:deals.read")).toBe(true);
    expect(covers("app:acme.crm.web:*", "app:acme.crm.webx:deals.read")).toBe(false);
    expect(covers("host:*", "host:users.read")).toBe(true);
    expect(covers("host:*", "app:a.b:c")).toBe(false);
    expect(covers("*", "app:a.b:c")).toBe(true);
    expect(covers("app:a.b:c", "app:a.b:c")).toBe(true);
  });
});
