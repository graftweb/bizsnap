import { describe, expect, it } from "vitest";
import { claimsOf, directory, fromRootstock, hasRole, needDelegation, PermissionRequiredError, platform, BizSnapError } from "@bizsnap/server-sdk";

type Handler = (path: string, init: RequestInit | undefined, opts: { as?: "app" }) => Response | Promise<Response>;

function env(app: Handler, host: Handler = () => new Response(null, { status: 404 })) {
  const calls: { target: string; path: string; as?: "app"; body?: unknown }[] = [];
  const fetcher = (target: string, h: Handler, opts: { as?: "app" }) => ({
    async fetch(path: string, init?: RequestInit) {
      calls.push({ target, path, ...(opts.as ? { as: opts.as } : {}), ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
      return h(path, init, opts);
    },
  });
  return {
    calls,
    env: { RS: { app: (id: string, opts: { as?: "app" } = {}) => fetcher(id, app, opts), host: (opts: { as?: "app" } = {}) => fetcher("host", host, opts) } } as never,
  };
}

describe("platform", () => {
  it("notifies and audits through bizsnap.platform", async () => {
    const e = env((path) => Response.json(path === "/notify" ? { ids: ["n1"] } : { id: "7" }, { status: path === "/notify" ? 202 : 201 }));
    expect(await platform(e.env).notify({ to: ["u1"], title: "Hi" })).toEqual({ ids: ["n1"] });
    expect(await platform(e.env, { as: "app" }).audit({ action: "deal.win" })).toEqual({ id: "7" });
    expect(e.calls).toEqual([
      { target: "bizsnap.platform", path: "/notify", body: { to: ["u1"], title: "Hi" } },
      { target: "bizsnap.platform", path: "/audit", as: "app", body: { action: "deal.win" } },
    ]);
  });

  it("throws PermissionRequiredError when the user has not allowed it", async () => {
    const e = env(() => needDelegation(["app:bizsnap.platform:notify.send"]));
    const err = await platform(e.env).notify({ to: ["u1"], title: "Hi" }).catch((x) => x);
    expect(err).toBeInstanceOf(PermissionRequiredError);
    expect(err.permissions).toEqual(["app:bizsnap.platform:notify.send"]);
    const res = err.toResponse();
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("BIZSNAP_PERMISSION_REQUIRED");
  });

  it("throws BizSnapError on other failures", async () => {
    const e = env(() => Response.json({ error: { code: "E_REQUEST_INVALID", message: "to: 1–100 user ids" } }, { status: 400 }));
    const err = await platform(e.env).notify({ to: [], title: "x" }).catch((x) => x);
    expect(err).toBeInstanceOf(BizSnapError);
    expect([err.code, err.status]).toEqual(["E_REQUEST_INVALID", 400]);
  });
});

describe("directory", () => {
  it("reads users from the host", async () => {
    const e = env(
      () => new Response(null, { status: 500 }),
      (path) => Response.json(path.startsWith("/org-units") ? { items: [{ id: "o1", name: "Sales" }] } : { items: [{ id: "u1", name: "Ann", status: "active" }] }),
    );
    const d = directory(e.env);
    expect((await d.search("an", { limit: 5 })).items[0]!.name).toBe("Ann");
    expect((await d.get("u1"))!.id).toBe("u1");
    expect(await d.byIds([])).toEqual([]);
    expect(await d.orgUnits()).toEqual([{ id: "o1", name: "Sales" }]);
    expect(e.calls.map((c) => c.path)).toEqual(["/users?q=an&limit=5", "/users?ids=u1", "/org-units"]);
  });
});

describe("permissions", () => {
  it("turns another app's missing scopes into a permission request", async () => {
    const forbidden = Response.json({ error: { code: "E_FORBIDDEN", message: "needs customers.read", detail: { missing: ["customers.read"] } } }, { status: 403 });
    const r = await fromRootstock("acme.md.web", forbidden);
    expect((await r.json()).error).toMatchObject({ code: "BIZSNAP_PERMISSION_REQUIRED", permissions: ["app:acme.md.web:customers.read"] });
    const ok = new Response("fine");
    expect(await fromRootstock("acme.md.web", ok)).toBe(ok);
    // The gateway's own refusal, before the user allowed anything of the other app: what the caller says it needs.
    const gateway = () => Response.json({ error: { code: "E_FORBIDDEN", message: "app:acme.crm.web: no scope of the target is allowed" } }, { status: 403 });
    expect((await (await fromRootstock("acme.crm.web", gateway(), { needs: ["deals.read"] })).json()).error.permissions).toEqual(["app:acme.crm.web:deals.read"]);
    expect((await fromRootstock("acme.crm.web", gateway())).status).toBe(403);
    // Rootstock's denials with full names: a missing consent, or the ceiling of the user's token.
    const denied = (code: string, reason: string) => Response.json({ error: { code, message: "denied", detail: { permissions: ["app:acme.crm.web:deals.read"], appId: "acme.sales.web", userId: "u1", reason } } }, { status: 403 });
    expect((await (await fromRootstock("acme.crm.web", denied("E_CONSENT_REQUIRED", "consent"))).json()).error.permissions).toEqual(["app:acme.crm.web:deals.read"]);
    expect((await (await fromRootstock("acme.crm.web", denied("E_FORBIDDEN", "ceiling"), { needs: ["other"] })).json()).error.permissions).toEqual(["app:acme.crm.web:deals.read"]);
    const grant = denied("E_SCOPE_NOT_GRANTED", "grant");
    expect(await fromRootstock("acme.crm.web", grant, { needs: ["deals.read"] })).toBe(grant);
    const offlineGrant = denied("E_CONSENT_REQUIRED", "grant");
    expect(await fromRootstock("acme.crm.web", offlineGrant)).toBe(offlineGrant);
    // The target offers this kind of caller no such scope: asking the user cannot help.
    const principal = denied("E_FORBIDDEN", "principal");
    expect(await fromRootstock("acme.crm.web", principal, { needs: ["deals.read"] })).toBe(principal);
    // A 0.3 requireScope behind a 0.2 gateway: reason principal, local names, and detail.missing.
    const old = Response.json({ error: { code: "E_FORBIDDEN", message: "needs deals.read", detail: { missing: ["deals.read"], permissions: ["deals.read"], reason: "principal", principal: "user" } } }, { status: 403 });
    expect((await (await fromRootstock("acme.crm.web", old)).json()).error.permissions).toEqual(["app:acme.crm.web:deals.read"]);
    const passthrough = needDelegation(["host:users.read"]);
    expect(await fromRootstock("acme.md.web", passthrough)).toBe(passthrough);
  });
});

describe("claims", () => {
  it("checks BizSnap claims", () => {
    const p = { tenantId: "t", kind: "client" as const, userId: "u1", scopes: [], requestId: "r", claims: { name: "Ann", roles: ["crm.user"], locale: "zh-CN", tz: "Asia/Shanghai" } };
    expect(claimsOf(p)).toEqual({ name: "Ann", roles: ["crm.user"], locale: "zh-CN", tz: "Asia/Shanghai" });
    expect(hasRole({ principal: p }, "crm.admin", "crm.user")).toBe(true);
    expect(claimsOf({ ...p, claims: { name: 1 } })).toBeUndefined();
    expect(claimsOf({ ...p, userId: undefined })).toBeUndefined();
  });
});
