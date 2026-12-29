import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { createTestEnv, type TestEnv } from "@graftweb/rootstock/testing";
import worker from "../server/index.js";
import type { Env } from "../rootstock-env";

const dir = fileURLToPath(new URL("..", import.meta.url));
let t: TestEnv<Env>;
let pushed: unknown[];

beforeEach(async () => {
  pushed = [];
  t = await createTestEnv<Env>({
    dir,
    host: async (request) => {
      pushed.push(await request.json());
      return new Response(null, { status: 202 });
    },
  });
});
afterEach(() => t.close());

const alice = { kind: "client" as const, userId: "alice", scopes: ["notify.send", "inbox.read", "audit.write", "prefs.self"], claims: { name: "Alice", roles: ["crm.user"] } };
const json = (body: unknown, init: RequestInit = {}) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), ...init });

describe("notifications", () => {
  it("sends, lists, reads and pushes", async () => {
    const sent = await t.fetch(worker, "/notify", { ...json({ to: ["alice", "bob", "alice"], title: "Deal won", path: "/crm/deals/42", level: "success", dedupKey: "deal-42" }), principal: { kind: "user-delegated", appId: "acme.crm.web", userId: "carol", scopes: ["notify.send"] } });
    expect(sent.status).toBe(202);
    expect((await sent.json()).ids).toHaveLength(2);
    expect(pushed).toHaveLength(1);
    expect((pushed[0] as { events: { userId: string; data: { appId: string } }[] }).events.map((e) => [e.userId, e.data.appId])).toEqual([
      ["alice", "acme.crm.web"],
      ["bob", "acme.crm.web"],
    ]);

    // The same dedupKey again is dropped.
    const again = await t.fetch(worker, "/notify", { ...json({ to: ["alice"], title: "Deal won", dedupKey: "deal-42" }), principal: { kind: "app", appId: "acme.crm.web", scopes: ["notify.send"] } });
    expect((await again.json()).ids).toEqual([]);

    const inbox = await (await t.fetch(worker, "/inbox", { principal: alice })).json();
    expect(inbox.unread).toBe(1);
    expect(inbox.items[0]).toMatchObject({ title: "Deal won", path: "/crm/deals/42", level: "success", appId: "acme.crm.web", read: false });
    expect((await t.fetch(worker, "/inbox/read", { ...json({ all: true }), principal: alice })).status).toBe(204);
    expect((await (await t.fetch(worker, "/inbox?unread=1", { principal: alice })).json()).items).toEqual([]);
  });

  it("asks for the delegated permission when an app lacks it for a user", async () => {
    const r = await t.fetch(worker, "/notify", { ...json({ to: ["bob"], title: "x" }), principal: { kind: "client", appId: "acme.crm.web", userId: "alice", scopes: [] } });
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: { code: "BIZSNAP_PERMISSION_REQUIRED", message: expect.any(String), permissions: ["app:bizsnap.platform:notify.send"] } });
  });

  it("checks what it is sent", async () => {
    expect((await t.fetch(worker, "/notify", { ...json({ to: [], title: "x" }), principal: alice })).status).toBe(400);
    expect((await t.fetch(worker, "/notify", { ...json({ to: ["a"], title: "x", path: "https://evil.test" }), principal: alice })).status).toBe(400);
    expect((await t.fetch(worker, "/notify", { ...json({ to: ["a"], title: "x", level: "loud" }), principal: alice })).status).toBe(400);
  });
});

describe("audit", () => {
  it("records who did it from the principal, and lists for the host only", async () => {
    const w = await t.fetch(worker, "/audit", { ...json({ action: "deal.approve", target: { type: "deal", id: "42", label: "Big deal" }, data: { amount: 1000 } }), principal: { kind: "user-delegated", appId: "acme.crm.web", userId: "alice", chain: ["acme.crm.web"], scopes: ["audit.write"], claims: { name: "Alice" } } });
    expect(w.status).toBe(201);
    expect((await t.fetch(worker, "/audit", { principal: alice })).status).toBe(403);
    const list = await (await t.fetch(worker, "/audit?app=acme.crm.web", { principal: { kind: "host", scopes: ["*"] } })).json();
    expect(list.items).toEqual([
      { id: "1", at: expect.any(String), source: "business", action: "deal.approve", actor: { type: "user", id: "alice", name: "Alice" }, appId: "acme.crm.web", chain: ["acme.crm.web"], target: { type: "deal", id: "42", label: "Big deal" }, data: { amount: 1000 } },
    ]);
    expect((await t.fetch(worker, "/audit", { ...json({ action: "Bad" }), principal: alice })).status).toBe(400);
  });

  it("is append only", async () => {
    await t.fetch(worker, "/audit", { ...json({ action: "deal.approve" }), principal: alice });
    await expect(t.env.DB.prepare("DELETE FROM audit").run()).rejects.toThrow(/append only/);
  });
});

describe("preferences", () => {
  it("keeps a user's own values with revisions", async () => {
    const put = await t.fetch(worker, "/prefs/sidebar", { ...json({ value: { pinned: ["crm-home"] } }, { method: "PUT" }), principal: alice });
    expect(await put.json()).toMatchObject({ key: "sidebar", value: { pinned: ["crm-home"] }, revision: 1 });
    expect((await t.fetch(worker, "/prefs/sidebar", { ...json({ value: {}, revision: 0 }, { method: "PUT" }), principal: alice })).status).toBe(409);
    expect((await t.fetch(worker, "/prefs/sidebar", { ...json({ value: { pinned: [] }, revision: 1 }, { method: "PUT" }), principal: alice })).status).toBe(200);
    const list = await (await t.fetch(worker, "/prefs", { principal: alice })).json();
    expect(list.items).toEqual([{ key: "sidebar", value: { pinned: [] }, revision: 2, updatedAt: expect.any(String) }]);
    const bob = await (await t.fetch(worker, "/prefs", { principal: { ...alice, userId: "bob" } })).json();
    expect(bob.items).toEqual([]);
  });

  it("gives defaults for the user's roles", async () => {
    const host = { kind: "host" as const, scopes: ["*"] };
    await t.fetch(worker, "/defaults/dashboard", { ...json({ value: { cells: [] } }, { method: "PUT" }), principal: host });
    await t.fetch(worker, "/defaults/dashboard", { ...json({ role: "crm.user", value: { cells: ["pipeline"] } }, { method: "PUT" }), principal: host });
    await t.fetch(worker, "/defaults/dashboard", { ...json({ role: "finance", value: { cells: ["ledger"] } }, { method: "PUT" }), principal: host });
    expect((await t.fetch(worker, "/defaults/dashboard", { ...json({ value: 1 }, { method: "PUT" }), principal: alice })).status).toBe(403);
    const d = await (await t.fetch(worker, "/prefs/defaults?key=dashboard", { principal: alice })).json();
    expect(d.items.map((x: { role?: string }) => x.role ?? "")).toEqual(["", "crm.user"]);
  });
});

it("forgets a user's notifications and preferences, not the audit", async () => {
  await t.fetch(worker, "/notify", { ...json({ to: ["alice"], title: "x" }), principal: alice });
  await t.fetch(worker, "/prefs/theme", { ...json({ value: "dark" }, { method: "PUT" }), principal: alice });
  await t.fetch(worker, "/audit", { ...json({ action: "a.b" }), principal: alice });
  await worker.purgeUser!({ userId: "alice" }, t.env, { principal: { kind: "app", appId: "bizsnap.platform", scopes: ["*"], tenantId: "t", requestId: "r" }, waitUntil() {} } as never);
  expect((await (await t.fetch(worker, "/inbox", { principal: alice })).json()).items).toEqual([]);
  expect((await (await t.fetch(worker, "/prefs", { principal: alice })).json()).items).toEqual([]);
  expect((await (await t.fetch(worker, "/audit", { principal: { kind: "host", scopes: ["*"] } })).json()).items).toHaveLength(1);
});
