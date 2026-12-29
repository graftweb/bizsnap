import { describe, expect, it, vi } from "vitest";
import type { AppPermissions, GrantRequest } from "../src/api/types";
import { DENY_COOLDOWN_MS, PermissionBroker, type PromptAnswer } from "../src/graft/permissions";

function setup(answer: PromptAnswer, over: Partial<AppPermissions> = {}) {
  let now = 1_000;
  const info: AppPermissions = {
    app: "a.web",
    requested: [{ permission: "crm.deal.read", reason: { en: "to list deals" } }, { permission: "crm.deal.write" }],
    granted: [],
    preTrusted: [],
    consented: [],
    denied: [],
    unavailable: [],
    ...over,
  };
  const grants: GrantRequest[] = [];
  const deps = {
    appPermissions: vi.fn(async () => structuredClone(info)),
    grant: vi.fn(async (req: GrantRequest) => {
      grants.push(req);
      info.granted.push(...req.allow);
      return { granted: req.allow, denied: req.deny ?? [] };
    }),
    prompt: vi.fn(async () => answer),
    changed: vi.fn(),
    text: (v: Record<string, string>) => v.en ?? "",
    now: () => now,
  };
  const broker = new PermissionBroker(deps as never);
  return { broker, deps, grants, info, advance: (ms: number) => (now += ms) };
}

describe("PermissionBroker", () => {
  it("grants what the user already has without asking", async () => {
    const { broker, deps } = setup("allow", { granted: ["crm.deal.read"] });
    expect(await broker.request("a.web", ["crm.deal.read"])).toEqual({ granted: ["crm.deal.read"], denied: [] });
    expect(deps.prompt).not.toHaveBeenCalled();
  });

  it("asks for requested permissions only, then grants and notifies", async () => {
    const { broker, deps, grants } = setup("allow");
    const r = await broker.request("a.web", ["crm.deal.read", "hr.salary.read"], "  export  ");
    expect(r).toEqual({ granted: ["crm.deal.read"], denied: ["hr.salary.read"] });
    expect(deps.prompt).toHaveBeenCalledWith({ appId: "a.web", permissions: [{ name: "crm.deal.read", reason: "to list deals" }], reason: "export" });
    expect(grants).toEqual([{ app: "a.web", allow: ["crm.deal.read"] }]);
    expect(deps.changed).toHaveBeenCalledWith("a.web", { granted: ["crm.deal.read"], revoked: [] });
  });

  it("does not ask again during the cooldown after a refusal", async () => {
    const { broker, deps, advance } = setup("deny");
    expect((await broker.request("a.web", ["crm.deal.read"])).denied).toEqual(["crm.deal.read"]);
    expect((await broker.request("a.web", ["crm.deal.read"])).denied).toEqual(["crm.deal.read"]);
    expect(deps.prompt).toHaveBeenCalledTimes(1);
    advance(DENY_COOLDOWN_MS + 1);
    await broker.request("a.web", ["crm.deal.read"]);
    expect(deps.prompt).toHaveBeenCalledTimes(2);
  });

  it("records deny-always as remembered", async () => {
    const { broker, grants } = setup("deny-always");
    await broker.request("a.web", ["crm.deal.write"]);
    expect(grants).toEqual([{ app: "a.web", allow: [], deny: ["crm.deal.write"], remember: true }]);
  });

  it("never asks for unavailable or denied permissions", async () => {
    const { broker, deps } = setup("allow", { unavailable: ["crm.deal.read"], denied: ["crm.deal.write"] });
    expect(await broker.request("a.web", ["crm.deal.read", "crm.deal.write"])).toEqual({ granted: [], denied: ["crm.deal.read", "crm.deal.write"] });
    expect(deps.prompt).not.toHaveBeenCalled();
  });

  it("joins a repeated request and shows one dialog at a time", async () => {
    const { broker, deps } = setup("allow");
    let open = 0;
    let most = 0;
    deps.prompt.mockImplementation(async () => {
      most = Math.max(most, ++open);
      await new Promise((r) => setTimeout(r, 5));
      open--;
      return "allow";
    });
    await Promise.all([
      broker.request("a.web", ["crm.deal.read"]),
      broker.request("a.web", ["crm.deal.read"]),
      broker.request("b.web", ["crm.deal.write"]).catch(() => undefined),
    ]);
    expect(most).toBe(1);
    expect(deps.prompt).toHaveBeenCalledTimes(2);
  });

  it("rejects malformed permission lists", async () => {
    const { broker } = setup("allow");
    expect(() => broker.request("a.web", "crm.deal.read")).toThrow(TypeError);
    expect(() => broker.request("a.web", [])).toThrow(TypeError);
    await expect(broker.check("a.web", [1])).rejects.toThrow(TypeError);
  });
});
