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
const isCheckFailure = (e: unknown) => /CHECK constraint failed/i.test(String((e as Error)?.message ?? e));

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
    const { results } = await env.DB.prepare("SELECT sku, name, on_hand, min_level FROM items WHERE " + v.where + (q ? " AND (sku LIKE ? OR name LIKE ?)" : "") + " ORDER BY sku LIMIT 200")
      .bind(...v.args, ...(q ? ["%" + q + "%", "%" + q + "%"] : []))
      .all();
    return Response.json({ items: results });
  })
  .get("/items/:sku", { scope: "stock.read" }, async (_request, env, ctx) => {
    const item = await findItem(env, ctx, ctx.params.sku!);
    const { results } = await env.DB.prepare("SELECT delta, reason, ref, user_id, at FROM movements WHERE sku = ? ORDER BY id DESC LIMIT 50").bind(item.sku).all();
    return Response.json({ item, movements: results });
  })
  // A correction (a count, a damaged part). The CHECK on on_hand refuses one that would go below zero, even
  // when two corrections race; the movement is written in the same batch, so both happen or neither.
  .post("/items/:sku/adjust", { scope: "stock.adjust", user: true }, async (request, env, ctx) => {
    const body = (await request.json()) as { delta?: unknown; reason?: unknown };
    const { delta, reason } = body;
    if (typeof delta !== "number" || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1_000_000) throw invalid("delta must be a non-zero integer");
    if (typeof reason !== "string" || !reason.trim() || reason.length > 200) throw invalid("reason must be a non-empty string of at most 200 characters");
    const item = await findItem(env, ctx, ctx.params.sku!);
    try {
      await env.DB.batch([
        env.DB.prepare("UPDATE items SET on_hand = on_hand + ? WHERE sku = ?").bind(delta, item.sku),
        env.DB.prepare("INSERT INTO movements (sku, delta, reason, user_id) VALUES (?, ?, ?, ?)").bind(item.sku, delta, reason, ctx.principal.userId!),
      ]);
    } catch (e) {
      if (isCheckFailure(e)) return refused("STOCK_SHORT", "not enough stock of " + item.sku, { sku: item.sku });
      throw e;
    }
    ctx.waitUntil(platform(env).audit({ action: "stock.adjust", target: { type: "item", id: item.sku, label: item.name }, data: { delta, reason } }).catch((e) => console.error("audit failed", e)));
    warnLowStock(env, ctx, [item.sku]);
    const after = await findItem(env, ctx, item.sku);
    return Response.json({ item: after });
  })
  // Reserves every line of an order, or none: one batch, and the CHECK fails it as a whole when a line is short.
  .post("/reservations", { scope: "stock.reserve", user: true }, async (request, env, ctx) => {
    const { ref, lines } = (await request.json()) as { ref?: unknown; lines?: unknown };
    if (typeof ref !== "string" || !/^[\w.-]{1,64}$/.test(ref)) throw invalid("ref must be 1 to 64 letters, digits, '.', '_' or '-'");
    if (!Array.isArray(lines) || lines.length === 0 || lines.length > 100) throw invalid("lines must have 1 to 100 entries");
    const wanted = new Map<string, number>();
    for (const l of lines as { sku?: unknown; qty?: unknown }[]) {
      if (typeof l?.sku !== "string" || !Number.isInteger(l.qty) || (l.qty as number) <= 0) throw invalid("each line needs a sku and a positive integer qty");
      wanted.set(l.sku, (wanted.get(l.sku) ?? 0) + (l.qty as number));
    }
    if (await env.DB.prepare("SELECT 1 FROM reservations WHERE ref = ?").bind(ref).first()) return Response.json({ ref, reserved: false, reason: "already reserved" });
    for (const sku of wanted.keys()) await findItem(env, ctx, sku);
    const userId = ctx.principal.userId!;
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO reservations (ref, user_id, app_id) VALUES (?, ?, ?)").bind(ref, userId, ctx.principal.appId ?? null),
        ...[...wanted].flatMap(([sku, qty]) => [
          env.DB.prepare("UPDATE items SET on_hand = on_hand - ? WHERE sku = ?").bind(qty, sku),
          env.DB.prepare("INSERT INTO movements (sku, delta, reason, ref, user_id) VALUES (?, ?, 'reservation', ?, ?)").bind(sku, -qty, ref, userId),
        ]),
      ]);
    } catch (e) {
      if (isCheckFailure(e)) return refused("STOCK_SHORT", "not enough stock for " + ref);
      if (/UNIQUE constraint failed/i.test(String((e as Error)?.message))) return Response.json({ ref, reserved: false, reason: "already reserved" });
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
