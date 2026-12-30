import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestEnv, type TestEnv } from "@graftweb/rootstock/testing";
import { PERMISSION_REQUIRED } from "@bizsnap/server-sdk";
import type { Env } from "../rootstock-env";
import worker from "../src/worker";

// The CRM's backend behind the gateway, as a stand-in: crmAnswer replaces its answer when set.
let crmAnswer: Response | undefined;
let t: TestEnv<Env>;

const deal = (stage: string, amount: number, customer: [number, string], owner: [string, string]) => ({ stage, amount, customer_id: customer[0], customer: customer[1], owner_id: owner[0], owner_name: owner[1] });
const acme: [number, string] = [1, "Acme"];
const bolt: [number, string] = [2, "Bolt"];
const ann: [string, string] = ["ann", "Ann"];
const ben: [string, string] = ["ben", "Ben"];

// The CRM's database as its migrations build it (sample rows included), for the readFrom binding CRM.
const crmMigrations = new URL("../../../crm/server/migrations/", import.meta.url);
const crmDb = readdirSync(crmMigrations)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(new URL(f, crmMigrations), "utf8"));

beforeEach(async () => {
  crmAnswer = undefined;
  t = await createTestEnv<Env>({
    dir: fileURLToPath(new URL("..", import.meta.url)),
    migrations: { CRM: crmDb },
    apps: {
      "acme.crm.web": (request) => {
        if (crmAnswer) return crmAnswer;
        expect(new URL(request.url).pathname).toBe("/deals");
        return Response.json({ deals: [deal("won", 100, acme, ann), deal("won", 50, bolt, ben), deal("lost", 10, acme, ann), deal("lead", 7, bolt, ann)] });
      },
    },
  });
});
afterEach(() => t.close());

const summary = () => t.fetch(worker, "/summary", { principal: { userId: "ann" } });

it("sums the CRM's deals", async () => {
  const r = await (await summary()).json();
  expect(r.total).toEqual({ won: 2, lost: 1, open: 1, wonAmount: 150, winRate: 2 / 3 });
  expect(r.byCustomer.map((c: any) => [c.name, c.won, c.lost, c.open, c.wonAmount])).toEqual([["Acme", 1, 1, 0, 100], ["Bolt", 1, 0, 1, 50]]);
  expect(r.byOwner.map((o: any) => o.key)).toEqual(["ann", "ben"]);
});

it("asks for the CRM's exported scope when the user has not allowed it", async () => {
  // The gateway: nothing of the CRM's scopes is left for this user and app; it names them locally.
  crmAnswer = Response.json({ error: { code: "E_FORBIDDEN", message: "needs crm.read", detail: { missing: ["crm.read"] } } }, { status: 403 });
  const res = await summary();
  expect(res.status).toBe(403);
  expect(await res.json()).toMatchObject({ error: { code: PERMISSION_REQUIRED, permissions: ["app:acme.crm.web:crm.read"] } });
});

it("asks for the CRM's scope when the gateway refuses the call", async () => {
  // What the gateway answers when the user's ceiling leaves none of the CRM's scopes: it names them in full.
  crmAnswer = Response.json({ error: { code: "E_FORBIDDEN", message: "app:acme.crm.web: no scope of the target is allowed", detail: { permissions: ["app:acme.crm.web:crm.read"], appId: "acme.sales.web", userId: "ann", reason: "ceiling" } } }, { status: 403 });
  const res = await summary();
  expect(res.status).toBe(403);
  expect(await res.json()).toMatchObject({ error: { code: PERMISSION_REQUIRED, permissions: ["app:acme.crm.web:crm.read"] } });
});

it("does not ask for a scope the app was not granted", async () => {
  // A scope the CRM does not export never enters this app's grant: no dialog can give it.
  crmAnswer = Response.json({ error: { code: "E_SCOPE_NOT_GRANTED", message: "not granted", detail: { notGranted: ["crm.write"] } } }, { status: 403 });
  const res = await summary();
  expect(res.status).toBe(502);
  expect(await res.json()).toMatchObject({ error: { code: "CRM_UNAVAILABLE" } });
});

it("needs its own scope", async () => {
  expect((await t.fetch(worker, "/summary", { principal: { userId: "ann", scopes: [] } })).status).toBe(403);
});

describe("company-wide totals", () => {
  const company = (scopes?: string[]) => t.fetch(worker, "/company", { principal: { userId: "ann", ...(scopes ? { scopes } : {}) } });

  it("reads the view the CRM exports", async () => {
    const r = await (await company()).json();
    const { results } = await t.env.CRM.prepare("SELECT stage, deals, amount FROM api_deal_stats").all<{ stage: string; deals: number; amount: number }>();
    const sum = (stage: string, k: "deals" | "amount") => results.filter((x) => x.stage === stage).reduce((n, x) => n + x[k], 0);
    expect(r).toMatchObject({ won: sum("won", "deals"), lost: sum("lost", "deals"), wonAmount: sum("won", "amount") });
    expect(r.won + r.lost + r.open).toBe(results.reduce((n, x) => n + x.deals, 0));
  });

  it("cannot write to the CRM's database", async () => {
    await expect(t.env.CRM.prepare("DELETE FROM deals").run()).rejects.toMatchObject({ code: "E_FORBIDDEN" });
  });

  it("needs report.company", async () => {
    expect((await company(["report.read"])).status).toBe(403);
  });
});
