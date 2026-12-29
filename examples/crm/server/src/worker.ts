// The CRM's backend: customers and deals. Other packages may read deals (bizsnap.json exports crm.read).
import { RootstockError, defineWorker, router, type RouteContext, type WorkerEnv } from "@graftweb/rootstock";
import { BizSnapError, PermissionRequiredError, claimsOf, directory, platform } from "@bizsnap/server-sdk";
import type { Env } from "../rootstock-env";

export const STAGES = ["lead", "qualified", "proposal", "won", "lost"] as const;
type Stage = (typeof STAGES)[number];

const invalid = (message: string) => new RootstockError("E_REQUEST_INVALID", message);
const refused = (code: string, message: string, detail?: Record<string, unknown>) => Response.json({ error: { code, message, ...(detail ? { detail } : {}) } }, { status: 409 });
const text = (v: unknown, name: string, max: number): string => {
  if (typeof v !== "string" || !v.trim() || v.length > max) throw invalid(name + " must be a non-empty string of at most " + max + " characters");
  return v.trim();
};
const id = (v: string | undefined): number => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) throw new RootstockError("E_NOT_FOUND", "no such record");
  return n;
};

/**
 * Rows a search may read. A query built from what the user typed (LIKE '%…%' reads every row it cannot rule out)
 * fails past it with E_SQL_BUDGET_EXCEEDED, instead of holding up the database.
 */
const SEARCH_BUDGET = { rowsRead: 50_000 };

const DEAL = "SELECT d.id, d.title, d.amount, d.stage, d.owner_id, d.owner_name, d.revision, d.updated_at, d.customer_id, c.name AS customer FROM deals d JOIN customers c ON c.id = d.customer_id";

/**
 * Platform calls after a change: logged when they fail, never answered (the change is done). Only calls that need
 * no consent belong here: audit.write is trusted for every app, and notifications go out as the app itself (a
 * consent asked for here would never reach the Shell, and the notification would be lost).
 */
function afterwards(ctx: RouteContext, what: string, p: Promise<unknown>): void {
  ctx.waitUntil(p.catch((e) => console.error(what + " failed:", (e as Error).message)));
}

const api = router<Env>()
  .get("/customers", { scope: "crm.read" }, async (request, env) => {
    const q = new URL(request.url).searchParams.get("q")?.trim();
    const db = q ? env.DB.withBudget(SEARCH_BUDGET) : env.DB;
    const { results } = await db.prepare(
      "SELECT c.id, c.name, c.city, count(d.id) AS deals, coalesce(sum(CASE WHEN d.stage NOT IN ('won', 'lost') THEN d.amount END), 0) AS open_amount FROM customers c LEFT JOIN deals d ON d.customer_id = c.id" +
        (q ? " WHERE c.name LIKE ?" : "") +
        " GROUP BY c.id ORDER BY c.name LIMIT 200",
    )
      .bind(...(q ? ["%" + q + "%"] : []))
      .all();
    return Response.json({ customers: results });
  })
  // Every SQL call is a round trip to the database: the customer and their deals are read in one batch.
  .get("/customers/:id", { scope: "crm.read" }, async (_request, env, ctx) => {
    const customerId = id(ctx.params.id);
    const [customer, deals] = await env.DB.batch([
      env.DB.prepare("SELECT id, name, city, created_at FROM customers WHERE id = ?").bind(customerId),
      env.DB.prepare(DEAL + " WHERE d.customer_id = ? ORDER BY d.id DESC").bind(customerId),
    ]);
    if (!customer!.results[0]) throw new RootstockError("E_NOT_FOUND", "no customer " + ctx.params.id);
    return Response.json({ customer: customer!.results[0], deals: deals!.results });
  })
  .post("/customers", { scope: "crm.write", user: true }, async (request, env, ctx) => {
    const body = (await request.json()) as { name?: unknown; city?: unknown };
    const name = text(body.name, "name", 200);
    const city = body.city === undefined || body.city === "" ? null : text(body.city, "city", 100);
    const row = await env.DB.prepare("INSERT INTO customers (name, city, created_by) VALUES (?, ?, ?) RETURNING id").bind(name, city, ctx.principal.userId!).first<{ id: number }>();
    afterwards(ctx, "audit", platform(env).audit({ action: "customer.create", target: { type: "customer", id: String(row!.id), label: name } }));
    return Response.json(row, { status: 201 });
  })
  .get("/deals", { scope: "crm.read" }, async (request, env) => {
    const params = new URL(request.url).searchParams;
    const stage = params.get("stage");
    const q = params.get("q")?.trim();
    if (stage && !STAGES.includes(stage as Stage)) throw invalid("unknown stage " + stage);
    const where = [stage ? "d.stage = ?" : "", q ? "(d.title LIKE ? OR c.name LIKE ?)" : ""].filter(Boolean);
    const db = q ? env.DB.withBudget(SEARCH_BUDGET) : env.DB;
    const { results } = await db.prepare(DEAL + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY d.updated_at DESC LIMIT 500")
      .bind(...(stage ? [stage] : []), ...(q ? ["%" + q + "%", "%" + q + "%"] : []))
      .all();
    return Response.json({ deals: results });
  })
  .get("/deals/:id", { scope: "crm.read" }, async (_request, env, ctx) => {
    const deal = await env.DB.prepare(DEAL + " WHERE d.id = ?").bind(id(ctx.params.id)).first();
    if (!deal) throw new RootstockError("E_NOT_FOUND", "no deal " + ctx.params.id);
    return Response.json({ deal });
  })
  .post("/deals", { scope: "crm.write", user: true }, async (request, env, ctx) => {
    const body = (await request.json()) as { customerId?: unknown; title?: unknown; amount?: unknown; owner?: { id?: unknown; name?: unknown } };
    const title = text(body.title, "title", 200);
    const { amount, customerId } = body;
    if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < 0) throw invalid("amount must be a non-negative integer");
    if (typeof customerId !== "number" || !Number.isSafeInteger(customerId)) throw invalid("customerId must be a customer's id");
    if (!(await env.DB.prepare("SELECT 1 FROM customers WHERE id = ?").bind(customerId).first())) throw invalid("no customer " + customerId);
    const me = { id: ctx.principal.userId!, name: claimsOf(ctx)?.name ?? ctx.principal.userId! };
    const owner = body.owner ? { id: text(body.owner.id, "owner.id", 100), name: text(body.owner.name, "owner.name", 200) } : me;
    const row = await env.DB.prepare("INSERT INTO deals (customer_id, title, amount, owner_id, owner_name) VALUES (?, ?, ?, ?, ?) RETURNING id")
      .bind(customerId, title, amount, owner.id, owner.name)
      .first<{ id: number }>();
    const dealId = String(row!.id);
    afterwards(ctx, "audit", platform(env).audit({ action: "deal.create", target: { type: "deal", id: dealId, label: title }, data: { amount, owner: owner.id } }));
    if (owner.id !== me.id) {
      afterwards(ctx, "notify", platform(env, { as: "app" }).notify({ to: [owner.id], title: me.name + " gave you a deal: " + title, path: "/crm/deals/" + dealId }));
    }
    return Response.json(row, { status: 201 });
  })
  // Moves a deal to another stage. The caller sends the revision it saw: a move by someone else in between makes
  // the update match nothing, and the caller is told to reload (STALE) instead of overwriting it.
  .post("/deals/:id/stage", { scope: "crm.write", user: true }, async (request, env, ctx) => {
    const { stage, revision } = (await request.json()) as { stage?: unknown; revision?: unknown };
    if (!STAGES.includes(stage as Stage)) throw invalid("stage must be one of " + STAGES.join(", "));
    if (typeof revision !== "number" || !Number.isSafeInteger(revision)) throw invalid("revision must be the deal's revision");
    const dealId = id(ctx.params.id);
    const moved = await env.DB.prepare(
      "UPDATE deals SET stage = ?, revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND revision = ? RETURNING id, title, owner_id, revision",
    )
      .bind(stage as Stage, dealId, revision)
      .first<{ id: number; title: string; owner_id: string; revision: number }>();
    if (!moved) {
      if (!(await env.DB.prepare("SELECT 1 FROM deals WHERE id = ?").bind(dealId).first())) throw new RootstockError("E_NOT_FOUND", "no deal " + dealId);
      return refused("STALE", "the deal changed since it was read", { id: dealId });
    }
    afterwards(ctx, "audit", platform(env).audit({ action: "deal.move", target: { type: "deal", id: String(dealId), label: moved.title }, data: { stage } }));
    if (moved.owner_id !== ctx.principal.userId) {
      const who = claimsOf(ctx)?.name ?? ctx.principal.userId!;
      afterwards(ctx, "notify", platform(env, { as: "app" }).notify({ to: [moved.owner_id], title: who + " moved " + moved.title + " to " + stage, path: "/crm/deals/" + dealId, level: stage === "lost" ? "warning" : "info" }));
    }
    return Response.json({ id: dealId, stage, revision: moved.revision });
  })
  // The open deals per stage, for the dashboard widget.
  .get("/pipeline", { scope: "crm.read" }, async (_request, env) => {
    const { results } = await env.DB.prepare("SELECT stage, count(*) AS deals, sum(amount) AS amount FROM deals GROUP BY stage").all<{ stage: Stage; deals: number; amount: number }>();
    return Response.json({ stages: STAGES.map((s) => results.find((r) => r.stage === s) ?? { stage: s, deals: 0, amount: 0 }) });
  })
  // People to give a deal to, from the Host's directory. It needs the user's permission (host:users.read): the
  // first time, directory() throws PermissionRequiredError, and the Shell asks the user.
  .get("/people", { scope: "crm.write", user: true }, async (request, env) => {
    const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
    const r = await directory(env).search(q, { limit: 20 });
    return Response.json({ people: r.items.filter((u) => u.status === "active").map((u) => ({ id: u.id, name: u.name, email: u.email })) });
  });

async function fetch(request: Request, env: WorkerEnv<Env>, ctx: Parameters<typeof api.fetch>[2]): Promise<Response> {
  try {
    return await api.fetch(request, env, ctx);
  } catch (e) {
    if (e instanceof PermissionRequiredError) return e.toResponse();
    if (e instanceof BizSnapError) {
      console.error("the platform or the Host refused:", e.code, e.message);
      return Response.json({ error: { code: "PLATFORM_FAILED", message: e.message } }, { status: 502 });
    }
    throw e;
  }
}

export default defineWorker<Env>({
  fetch,
  async health(_event, env) {
    await env.DB.prepare("SELECT count(*) FROM deals").first();
  },
});
