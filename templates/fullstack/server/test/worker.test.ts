import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTestEnv, type TestEnv } from "@graftweb/rootstock/testing";
import { PERMISSION_REQUIRED, permissionRequired } from "@bizsnap/server-sdk";
import type { Env } from "../rootstock-env";
import worker from "../src/worker";

// The platform app, as a stand-in: it records what it is sent, and answers notifications sent for a user with
// notifyAnswer if set (the app's own identity was given notify.send at install).
let sent: { path: string; body: any; as?: "app" }[];
let notifyAnswer: Response | undefined;
let t: TestEnv<Env>;

beforeEach(async () => {
  sent = [];
  notifyAnswer = undefined;
  t = await createTestEnv<Env>({
    dir: fileURLToPath(new URL("..", import.meta.url)),
    apps: {
      "bizsnap.platform": async (request, { as }) => {
        const path = new URL(request.url).pathname;
        if (path === "/notify" && notifyAnswer && as !== "app") return notifyAnswer;
        sent.push({ path, body: await request.json(), as });
        return Response.json({ id: "1" }, { status: path === "/notify" ? 202 : 201 });
      },
    },
  });
  await t.env.DB.prepare("UPDATE items SET owner_id = 'olga' WHERE sku = 'BRKT-01'").run();
  await t.env.DB.prepare("INSERT INTO items (sku, name, on_hand, org_unit) VALUES ('SECRET', 'Prototype', 1, 'rnd')").run();
});
afterEach(() => t.close());

const post = (path: string, body: unknown, principal: object = {}) => t.fetch(worker, path, { method: "POST", body: JSON.stringify(body), principal });
const onHand = async (sku: string) => (await t.env.DB.prepare("SELECT on_hand FROM items WHERE sku = ?").bind(sku).first<{ on_hand: number }>())!.on_hand;

// What the Host signs for a user (@bizsnap/server-sdk BizSnapClaims).
const claims = (orgUnits: string[]) => ({ name: "Alice", roles: [], locale: "en", tz: "UTC", orgUnits });

it("lists the items of the caller's organization units and the shared ones", async () => {
  const skus = async (orgUnits: string[]) => ((await (await t.fetch(worker, "/items", { principal: { claims: claims(orgUnits) } })).json()) as { items: { sku: string }[] }).items.map((i) => i.sku);
  expect(await skus([])).toEqual(["BOLT-M8", "BRKT-01", "NUT-M8"]);
  expect(await skus(["rnd"])).toContain("SECRET");
  expect((await t.fetch(worker, "/items/SECRET", { principal: { claims: claims(["sales"]) } })).status).toBe(404);
});

it("searches within a budget of rows read", async () => {
  const budget = vi.spyOn(t.env.DB, "withBudget");
  const res = await t.fetch(worker, "/items?q=M8");
  expect(((await res.json()) as { items: { sku: string }[] }).items.map((i) => i.sku)).toEqual(["BOLT-M8", "NUT-M8"]);
  expect(budget).toHaveBeenCalledWith({ rowsRead: 50_000 });
});

it("adjusts stock, records the movement and audits it", async () => {
  const res = await post("/items/BOLT-M8/adjust", { delta: -200, reason: "count" }, { userId: "alice" });
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ item: { sku: "BOLT-M8", on_hand: 1000 } });
  expect(await onHand("BOLT-M8")).toBe(1000);
  const detail = (await (await t.fetch(worker, "/items/BOLT-M8")).json()) as { item: { on_hand: number }; movements: { delta: number }[] };
  expect([detail.item.on_hand, detail.movements.map((m) => m.delta)]).toEqual([1000, [-200]]);
  expect(sent).toContainEqual({ path: "/audit", as: undefined, body: { action: "stock.adjust", target: { type: "item", id: "BOLT-M8", label: "Bolt M8" }, data: { delta: -200, reason: "count" } } });
});

it("never goes below zero", async () => {
  const res = await post("/items/BRKT-01/adjust", { delta: -41, reason: "count" });
  expect(res.status).toBe(409);
  expect(await res.json()).toMatchObject({ error: { code: "STOCK_SHORT" } });
  expect(await onHand("BRKT-01")).toBe(40);
  expect((await t.env.DB.prepare("SELECT count(*) AS n FROM movements").first<{ n: number }>())!.n).toBe(0);
});

it("tells the owner when an item runs low, as the app, naming who made the change", async () => {
  // Even when the user has not allowed notifications for them: the change is done, there is no one to ask.
  notifyAnswer = Response.json(permissionRequired(["app:bizsnap.platform:notify.send"]), { status: 403 });
  expect((await post("/items/BRKT-01/adjust", { delta: -20, reason: "count" }, { userId: "alice", claims: claims([]) })).status).toBe(200);
  expect(sent.filter((s) => s.path === "/notify")).toMatchObject([{ as: "app", body: { to: ["olga"], body: "20 left of BRKT-01, after a change by Alice", path: "/inventory/BRKT-01" } }]);
});

it("asks for the user's permission before notifying for them", async () => {
  notifyAnswer = Response.json(permissionRequired(["app:bizsnap.platform:notify.send"]), { status: 403 });
  const res = await post("/items/BRKT-01/restock-request", {});
  expect(res.status).toBe(403);
  expect(await res.json()).toMatchObject({ error: { code: PERMISSION_REQUIRED, permissions: ["app:bizsnap.platform:notify.send"] } });

  // Not in the administrator's grant: the user cannot allow it.
  notifyAnswer = Response.json({ error: { code: "E_SCOPE_NOT_GRANTED", message: "not granted" } }, { status: 403 });
  expect((await post("/items/BRKT-01/restock-request", {})).status).toBe(502);

  notifyAnswer = undefined;
  expect((await post("/items/BRKT-01/restock-request", {})).status).toBe(204);
  expect(sent.find((s) => s.path === "/notify")).toMatchObject({ as: undefined, body: { to: ["olga"], title: "Please restock Bracket" } });
});

it("checks scopes and input", async () => {
  expect((await t.fetch(worker, "/items", { principal: { scopes: ["stock.adjust"] } })).status).toBe(403);
  expect((await post("/items/BOLT-M8/adjust", { delta: 1, reason: "x" }, "anonymous" as never)).status).toBe(401);
  expect((await post("/items/BOLT-M8/adjust", { delta: 1.5, reason: "x" })).status).toBe(400);
});
