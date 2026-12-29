import { describe, expect, it } from "vitest";
import { ApiError } from "../src/api/http";
import { adminApi } from "../src/admin/api";
import { compareVersions, jobPath, packagePath } from "../src/admin/pages/packages/parts";

function recorder(answer: (url: string, init: RequestInit) => Response = () => Response.json({ items: [] })) {
  const calls: { url: string; method: string; type?: string; body?: unknown }[] = [];
  const fetcher = (async (url: string, init: RequestInit = {}) => {
    const type = (init.headers as Record<string, string>)["content-type"];
    calls.push({ url, method: init.method ?? "GET", ...(type ? { type } : {}), ...(typeof init.body === "string" ? { body: JSON.parse(init.body) } : init.body ? { body: "raw" } : {}) });
    return answer(url, init);
  }) as typeof fetch;
  return { calls, api: adminApi("/api", fetcher) };
}

describe("admin api", () => {
  it("builds the admin API's requests", async () => {
    const { calls, api } = recorder();
    await api.users.list({ q: "ann", limit: 50, cursor: undefined });
    await api.users.update("u 1", { revision: 2, roles: ["admin"] });
    await api.packages.plan("acme.crm", "1.2.0");
    await api.packages.uninstall("acme.crm", true);
    await api.audit({ source: "business", action: "deal.win" });
    await api.defaults.put("dashboard", { cells: [] });
    expect(calls).toEqual([
      { url: "/api/admin/users?q=ann&limit=50", method: "GET" },
      { url: "/api/admin/users/u%201", method: "PATCH", type: "application/json", body: { revision: 2, roles: ["admin"] } },
      { url: "/api/admin/packages/acme.crm/plan?version=1.2.0", method: "GET" },
      { url: "/api/admin/packages/acme.crm?purge=true", method: "DELETE" },
      { url: "/api/admin/audit?source=business&action=deal.win", method: "GET" },
      { url: "/api/admin/defaults/dashboard", method: "PUT", type: "application/json", body: { role: null, value: { cells: [] } } },
    ]);
  });

  it("uploads packages as they are", async () => {
    const { calls, api } = recorder(() => Response.json({ id: "acme.crm", version: "1.0.0", issues: [], plan: {} }, { status: 201 }));
    const r = await api.packages.upload(new Uint8Array([80, 75, 3, 4]));
    expect(r.id).toBe("acme.crm");
    expect(calls[0]).toEqual({ url: "/api/admin/packages", method: "POST", type: "application/octet-stream", body: "raw" });
  });

  it("reports a missing backend when the answer is not JSON", async () => {
    const { api } = recorder(() => new Response("<!doctype html>", { headers: { "content-type": "text/html" } }));
    const e = await api.users.list().catch((x: unknown) => x);
    expect([(e as ApiError).status, (e as ApiError).code]).toEqual([404, "E_NO_BACKEND"]);
  });

  it("turns error bodies into ApiError", async () => {
    const { api } = recorder(() => Response.json({ error: { code: "E_CONFLICT", message: "the tenant needs at least one active administrator", detail: { users: 1 } } }, { status: 409 }));
    const e = await api.roles.remove("admin").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect([(e as ApiError).status, (e as ApiError).code, (e as ApiError).detail]).toEqual([409, "E_CONFLICT", { users: 1 }]);
  });
});

describe("package pages", () => {
  it("orders versions", () => {
    expect(["1.10.0", "1.2.0", "1.2.0-beta.1", "0.9.9"].sort(compareVersions)).toEqual(["0.9.9", "1.2.0-beta.1", "1.2.0", "1.10.0"]);
  });

  it("links absolutely", () => {
    expect(jobPath("acme.crm", "j/1")).toBe("/admin/packages/acme.crm/jobs/j%2F1");
    expect(packagePath("a b")).toBe("/admin/packages/a%20b");
  });
});
