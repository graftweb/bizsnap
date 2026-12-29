// A stock service: items and their stock, corrections and reservations. Other apps reserve stock with the scopes
// bizsnap.json exports; users of other organization units do not see a unit's items (claims.orgUnits).
import { RootstockError, defineWorker, router, type RouteContext, type WorkerEnv } from "@graftweb/rootstock";
import type { Env } from "../rootstock-env";
import { BizSnapError, PermissionRequiredError, claimsOf, platform } from "@bizsnap/server-sdk";

interface Item {
  sku: string;
  name: string;
  on_hand: number;
  min_level: number;
  org_unit: string | null;
  owner_id: string | null;
}

const invalid = (message: string) => new RootstockError("E_REQUEST_INVALID", message);
/** A business rule refused the request: an error of the app's own, in Rootstock's error shape. */
const refused = (code: string, message: string, detail?: Record<string, unknown>) => Response.json({ error: { code, message, ...(detail ? { detail } : {}) } }, { status: 409 });
/** The statement of a batch whose expectation did not hold (E_SQL with detail.failedExpectation): nothing was written. */
function failedExpectation(e: unknown): number | undefined {
  const err = e as { code?: string; detail?: { failedExpectation?: { index?: unknown } } } | null;
  const index = err?.code === "E_SQL" ? err.detail?.failedExpectation?.index : undefined;
  return typeof index === "number" ? index : undefined;
}

/**
 * Rows a search may read. A query built from what the user typed (LIKE '%…%' reads every row it cannot rule out)
 * fails past it with E_SQL_BUDGET_EXCEEDED, instead of holding up the database.
 */
const SEARCH_BUDGET = { rowsRead: 50_000 };

/** The items the caller may see: their organization units' and the shared ones. An app's own identity sees all. */
function visible(ctx: RouteContext): { where: string; args: string[] } {
  if (ctx.principal.userId === undefined) return { where: "1", args: [] };
  const units = claimsOf(ctx)?.orgUnits ?? [];
  return { where: "(org_unit IS NULL" + (units.length ? " OR org_unit IN (" + units.map(() => "?").join(",") + ")" : "") + ")", args: units };
}

async function findItem(env: WorkerEnv<Env>, ctx: RouteContext, sku: string): Promise<Item> {
  const v = visible(ctx);
  const item = await env.DB.prepare("SELECT * FROM items WHERE sku = ? AND " + v.where).bind(sku, ...v.args).first<Item>();
  if (!item) throw new RootstockError("E_NOT_FOUND", "no item " + sku);
  return item;
}

/**
 * Tells the owners of items that fell below their minimum level. Best effort: a failure is logged, not answered.
 * The change is already done, so no consent can be asked for any more: the notification goes out as the app
 * itself (auth.requests.app in rootstock.json, granted at install), and names the user who made the change.
 */
function warnLowStock(env: WorkerEnv<Env>, ctx: RouteContext, skus: string[]): void {
  const who = claimsOf(ctx)?.name ?? ctx.principal.userId ?? "an app";
  ctx.waitUntil(
    (async () => {
      const low = await env.DB.prepare("SELECT sku, name, on_hand, owner_id FROM items WHERE on_hand < min_level AND owner_id IS NOT NULL AND sku IN (" + skus.map(() => "?").join(",") + ")")
        .bind(...skus)
        .all<Item>();
      for (const i of low.results) {
        await platform(env, { as: "app" }).notify({ to: [i.owner_id!], title: "Low stock: " + i.name, body: i.on_hand + " left of " + i.sku + ", after a change by " + who, level: "warning", dedupKey: "low-stock:" + i.sku + ":" + i.on_hand });
      }
    })().catch((e) => console.error("low-stock notification failed", e)),
  );
}

const api = router<Env>()
  .get("/items", { scope: "stock.read" }, async (request, env, ctx) => {
    const q = new URL(request.url).searchParams.get("q")?.trim();
    const v = visible(ctx);
    const { results } = await env.DB.withBudget(SEARCH_BUDGET)
      .prepare("SELECT sku, name, on_hand, min_level FROM items WHERE " + v.where + (q ? " AND (sku LIKE ? OR name LIKE ?)" : "") + " ORDER BY sku LIMIT 200")
      .bind(...v.args, ...(q ? ["%" + q + "%", "%" + q + "%"] : []))
      .all();
    return Response.json({ items: results });
  })
  // Every SQL call is a round trip to the database: the item and its movements are read in one batch.
  .get("/items/:sku", { scope: "stock.read" }, async (_request, env, ctx) => {
    const sku = ctx.params.sku!;
    const v = visible(ctx);
    const [item, movements] = await env.DB.batch([
      env.DB.prepare("SELECT * FROM items WHERE sku = ? AND " + v.where).bind(sku, ...v.args),
      env.DB.prepare("SELECT delta, reason, ref, user_id, at FROM movements WHERE sku = ? ORDER BY id DESC LIMIT 50").bind(sku),
    ]);
    if (!item!.results[0]) throw new RootstockError("E_NOT_FOUND", "no item " + sku);
    return Response.json({ item: item!.results[0], movements: movements!.results });
  })
  // A correction (a count, a damaged part). The update only matches while the stock stays at zero or above, and the
  // batch expects it to change one row: otherwise nothing is written, the movement included, even when two
  // corrections race.
  .post("/items/:sku/adjust", { scope: "stock.adjust", user: true }, async (request, env, ctx) => {
    const body = (await request.json()) as { delta?: unknown; reason?: unknown };
    const { delta, reason } = body;
    if (typeof delta !== "number" || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1_000_000) throw invalid("delta must be a non-zero integer");
    if (typeof reason !== "string" || !reason.trim() || reason.length > 200) throw invalid("reason must be a non-empty string of at most 200 characters");
    const item = await findItem(env, ctx, ctx.params.sku!);
    let after: Item;
    try {
      const [updated] = await env.DB.batch<Item>(
        [
          env.DB.prepare("UPDATE items SET on_hand = on_hand + ? WHERE sku = ? AND on_hand + ? >= 0 RETURNING *").bind(delta, item.sku, delta),
          env.DB.prepare("INSERT INTO movements (sku, delta, reason, user_id) VALUES (?, ?, ?, ?)").bind(item.sku, delta, reason, ctx.principal.userId!),
        ],
        { expect: [{ index: 0, changes: 1 }] },
      );
      after = updated!.results[0]!;
    } catch (e) {
      if (failedExpectation(e) === 0) return refused("STOCK_SHORT", "not enough stock of " + item.sku, { sku: item.sku });
      throw e;
    }
    ctx.waitUntil(platform(env).audit({ action: "stock.adjust", target: { type: "item", id: item.sku, label: item.name }, data: { delta, reason } }).catch((e) => console.error("audit failed", e)));
    warnLowStock(env, ctx, [item.sku]);
    return Response.json({ item: after });
  })
  // Reserves every line of an order, or none, in one batch: each line's update only matches while there is enough
  // stock, and the batch expects every statement to change one row, the reservation's own first (a ref already
  // reserved changes none). The first that does not rolls the whole batch back and says which it was.
  .post("/reservations", { scope: "stock.reserve", user: true }, async (request, env, ctx) => {
    const { ref, lines } = (await request.json()) as { ref?: unknown; lines?: unknown };
    if (typeof ref !== "string" || !/^[\w.-]{1,64}$/.test(ref)) throw invalid("ref must be 1 to 64 letters, digits, '.', '_' or '-'");
    if (!Array.isArray(lines) || lines.length === 0 || lines.length > 100) throw invalid("lines must have 1 to 100 entries");
    const wanted = new Map<string, number>();
    for (const l of lines as { sku?: unknown; qty?: unknown }[]) {
      if (typeof l?.sku !== "string" || !Number.isInteger(l.qty) || (l.qty as number) <= 0) throw invalid("each line needs a sku and a positive integer qty");
      wanted.set(l.sku, (wanted.get(l.sku) ?? 0) + (l.qty as number));
    }
    // The items the caller may see, in one query rather than one per line.
    const skus = [...wanted.keys()];
    const v = visible(ctx);
    const { results: found } = await env.DB.prepare("SELECT sku FROM items WHERE sku IN (" + skus.map(() => "?").join(",") + ") AND " + v.where)
      .bind(...skus, ...v.args)
      .all<{ sku: string }>();
    const missing = skus.filter((s) => !found.some((r) => r.sku === s));
    if (missing.length) throw new RootstockError("E_NOT_FOUND", "no item " + missing.join(", "));
    const userId = ctx.principal.userId!;
    const statements = [env.DB.prepare("INSERT INTO reservations (ref, user_id, app_id) VALUES (?, ?, ?) ON CONFLICT (ref) DO NOTHING").bind(ref, userId, ctx.principal.appId ?? null)];
    const lineAt = new Map<number, string>();
    for (const [sku, qty] of wanted) {
      lineAt.set(statements.length, sku);
      statements.push(
        env.DB.prepare("UPDATE items SET on_hand = on_hand - ? WHERE sku = ? AND on_hand >= ?").bind(qty, sku, qty),
        env.DB.prepare("INSERT INTO movements (sku, delta, reason, ref, user_id) VALUES (?, ?, 'reservation', ?, ?)").bind(sku, -qty, ref, userId),
      );
    }
    try {
      await env.DB.batch(statements, { expect: [0, ...lineAt.keys()].map((index) => ({ index, changes: 1 })) });
    } catch (e) {
      const at = failedExpectation(e);
      if (at === 0) return Response.json({ ref, reserved: false, reason: "already reserved" });
      const sku = at === undefined ? undefined : lineAt.get(at);
      if (sku) return refused("STOCK_SHORT", "not enough stock of " + sku + " for " + ref, { sku });
      throw e;
    }
    ctx.waitUntil(platform(env).audit({ action: "stock.reserve", target: { type: "reservation", id: ref }, data: { lines: Object.fromEntries(wanted) } }).catch((e) => console.error("audit failed", e)));
    warnLowStock(env, ctx, [...wanted.keys()]);
    return Response.json({ ref, reserved: true }, { status: 201 });
  })
  // Asks an item's owner to restock it: a message the user sends, so it goes out for the user and needs their
  // consent. It is awaited, not left to waitUntil: without consent the route answers BIZSNAP_PERMISSION_REQUIRED,
  // the Shell asks the user, and the call is retried.
  .post("/items/:sku/restock-request", { scope: "stock.read", user: true }, async (_request, env, ctx) => {
    const item = await findItem(env, ctx, ctx.params.sku!);
    if (!item.owner_id) return refused("NO_OWNER", item.sku + " has no owner to ask");
    await platform(env).notify({ to: [item.owner_id], title: "Please restock " + item.name, body: item.on_hand + " of " + item.sku + " left" });
    return new Response(null, { status: 204 });
  });

/**
 * A permission the user has not allowed yet goes back as the platform asked for it (403
 * BIZSNAP_PERMISSION_REQUIRED): the Shell asks the user and retries. Any other refusal of the platform (such as
 * E_SCOPE_NOT_GRANTED: not in the administrator's grant, which no dialog can give) is logged.
 */
async function fetch(request: Request, env: WorkerEnv<Env>, ctx: Parameters<typeof api.fetch>[2]): Promise<Response> {
  try {
    return await api.fetch(request, env, ctx);
  } catch (e) {
    if (e instanceof PermissionRequiredError) return e.toResponse();
    if (e instanceof BizSnapError) {
      console.error("the platform app refused:", e.code, e.message);
      return Response.json({ error: { code: "PLATFORM_FAILED", message: e.message } }, { status: 502 });
    }
    throw e;
  }
}

export default defineWorker<Env>({
  fetch,
  // The smoke check of a new deployment, before it takes traffic: throwing keeps the active one.
  async health(_event, env) {
    await env.DB.prepare("SELECT count(*) FROM items").first();
  },
});
