import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTestEnv, type TestEnv } from "@graftweb/rootstock/testing";
import { PERMISSION_REQUIRED, permissionRequired } from "@bizsnap/server-sdk";
import type { Env } from "../rootstock-env";
import worker from "../src/worker";

let sent: { path: string; body: any; as?: "app" }[];
let usersAllowed: boolean;
let t: TestEnv<Env>;

beforeEach(async () => {
  sent = [];
  usersAllowed = true;
  t = await createTestEnv<Env>({
    dir: fileURLToPath(new URL("..", import.meta.url)),
    // The platform app and the Host's directory, as stand-ins.
    apps: {
      "bizsnap.platform": async (request, { as }) => {
        sent.push({ path: new URL(request.url).pathname, body: await request.json(), as });
        return Response.json({ ids: ["1"] }, { status: 202 });
      },
    },
    host: async (request) => {
      if (!usersAllowed) return Response.json(permissionRequired(["host:users.read"]), { status: 403 });
      const q = new URL(request.url).searchParams.get("q");
      return Response.json({ items: [{ id: "bob", name: "Bob", status: "active" }, { id: "eve", name: "Eve", status: "disabled" }].filter((u) => !q || u.name.toLowerCase().includes(q)) });
    },
  });
});
afterEach(() => t.close());

const alice = { userId: "alice", claims: { name: "Alice", roles: [], locale: "en", tz: "UTC" } };
const post = (path: string, body: unknown, principal: object = alice) => t.fetch(worker, path, { method: "POST", body: JSON.stringify(body), principal });
const get = async (path: string) => (await t.fetch(worker, path, { principal: alice })).json() as Promise<any>;

it("adds customers and deals, and gives a deal to someone else", async () => {
  const c = await (await post("/customers", { name: "Delta Retail", city: "Wuhan" })).json();
  const res = await post("/deals", { customerId: c.id, title: "POS upgrade", amount: 30000, owner: { id: "bob", name: "Bob" } });
  expect(res.status).toBe(201);
  const { deal } = await get("/deals/" + (await res.json()).id);
  expect(deal).toMatchObject({ customer: "Delta Retail", owner_id: "bob", stage: "lead", revision: 1 });
  expect(sent.map((s) => s.path)).toEqual(["/audit", "/audit", "/notify"]);
  // Audited for Alice; the notification goes out as the app (no consent to ask for after the change), naming her.
  expect(sent.map((s) => s.as)).toEqual([undefined, undefined, "app"]);
  expect(sent[2]!.body).toMatchObject({ to: ["bob"], title: "Alice gave you a deal: POS upgrade", path: "/crm/deals/" + deal.id });
});

it("moves a deal once per revision", async () => {
  const { deal } = await get("/deals/3");
  const first = await post("/deals/3/stage", { stage: "proposal", revision: deal.revision });
  expect(await first.json()).toMatchObject({ stage: "proposal", revision: deal.revision + 1 });
  const second = await post("/deals/3/stage", { stage: "lost", revision: deal.revision });
  expect(second.status).toBe(409);
  expect(await second.json()).toMatchObject({ error: { code: "STALE" } });
  expect((await get("/deals/3")).deal.stage).toBe("proposal");
  // dev-user owns it: told about the move.
  expect(sent.find((s) => s.path === "/notify")).toMatchObject({ as: "app", body: { to: ["dev-user"], title: "Alice moved Fleet tracking to proposal" } });
});

it("searches customers and deals within a budget of rows read", async () => {
  const budget = vi.spyOn(t.env.DB, "withBudget");
  const c = await (await post("/customers", { name: "Delta Retail" })).json();
  await post("/deals", { customerId: c.id, title: "POS upgrade", amount: 30000 });
  expect((await get("/customers?q=Delta")).customers.map((x: any) => x.name)).toEqual(["Delta Retail"]);
  expect((await get("/deals?q=POS")).deals.map((d: any) => d.title)).toEqual(["POS upgrade"]);
  expect(budget).toHaveBeenCalledTimes(2);
  expect(budget).toHaveBeenCalledWith({ rowsRead: 50_000 });
  const { customer, deals } = await get("/customers/" + c.id);
  expect([customer.name, deals.map((d: any) => d.title)]).toEqual(["Delta Retail", ["POS upgrade"]]);
  expect((await t.fetch(worker, "/customers/999", { principal: alice })).status).toBe(404);
});

it("sums the pipeline per stage", async () => {
  const { stages } = await get("/pipeline");
  expect(stages.map((s: any) => s.stage)).toEqual(["lead", "qualified", "proposal", "won", "lost"]);
  expect(stages.find((s: any) => s.stage === "proposal")).toEqual({ stage: "proposal", deals: 1, amount: 120000 });
  expect(stages.find((s: any) => s.stage === "lost")).toEqual({ stage: "lost", deals: 0, amount: 0 });
});

it("searches people in the directory once the user allows it", async () => {
  usersAllowed = false;
  const refused = await t.fetch(worker, "/people?q=b", { principal: alice });
  expect(refused.status).toBe(403);
  expect(await refused.json()).toMatchObject({ error: { code: PERMISSION_REQUIRED, permissions: ["host:users.read"] } });
  usersAllowed = true;
  expect(await get("/people?q=")).toEqual({ people: [{ id: "bob", name: "Bob" }] });
});

it("checks input and scopes", async () => {
  expect((await post("/deals", { customerId: 99, title: "x", amount: 1 })).status).toBe(400);
  expect((await post("/deals", { customerId: 1, title: "x", amount: -1 })).status).toBe(400);
  expect((await post("/deals/1/stage", { stage: "done", revision: 1 })).status).toBe(400);
  expect((await t.fetch(worker, "/deals/abc", { principal: alice })).status).toBe(404);
  expect((await t.fetch(worker, "/customers", { principal: { scopes: ["crm.write"] } })).status).toBe(403);
  expect((await post("/customers", { name: "x" }, "anonymous" as never)).status).toBe(401);
});
