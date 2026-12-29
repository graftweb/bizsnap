import { Hono } from "hono";
import { audit } from "../audit.js";
import type { AppEnv } from "../context.js";
import { newId } from "../crypto.js";
import { all, first, run } from "../db.js";
import { conflict, invalid, notFound } from "../errors.js";
import { admin, authed, jsonBody } from "../middleware.js";
import { object, optStr, str } from "../validate.js";

interface UnitRow {
  id: string;
  name: string;
  parent_id: string | null;
}

const out = (u: UnitRow, members: number) => ({ id: u.id, name: u.name, ...(u.parent_id ? { parentId: u.parent_id } : {}), members });

/** Whether making `parent` the parent of `id` would make a cycle. */
async function cycles(db: D1Database, tenantId: string, id: string, parent: string): Promise<boolean> {
  let cur: string | null = parent;
  for (let i = 0; cur && i < 100; i++) {
    if (cur === id) return true;
    cur = (await first<{ parent_id: string | null }>(db, "SELECT parent_id FROM org_units WHERE tenant_id = ? AND id = ?", tenantId, cur))?.parent_id ?? null;
  }
  return false;
}

export const adminOrgRoutes = new Hono<AppEnv>()
  .use("*", authed, admin)
  .get("/", async (c) => {
    const t = c.get("tenant");
    const rows = await all<UnitRow & { members: number }>(c.env.DB, "SELECT o.id, o.name, o.parent_id, (SELECT COUNT(*) FROM user_org_units m WHERE m.tenant_id = o.tenant_id AND m.unit_id = o.id) AS members FROM org_units o WHERE o.tenant_id = ? ORDER BY o.name", t.id);
    return c.json({ items: rows.map((r) => out(r, r.members)) });
  })
  .post("/", async (c) => {
    const b = object(await jsonBody(c));
    const t = c.get("tenant");
    const name = str(b, "name", { min: 1, max: 100 });
    const parentId = optStr(b, "parentId", { max: 64 });
    if (parentId && !(await first(c.env.DB, "SELECT 1 FROM org_units WHERE tenant_id = ? AND id = ?", t.id, parentId))) throw invalid("parentId: no such unit");
    const id = newId();
    await run(c.env.DB, "INSERT INTO org_units (tenant_id, id, name, parent_id) VALUES (?, ?, ?, ?)", t.id, id, name, parentId ?? null);
    await audit(c, t.id, { action: "org.create", target: { type: "org-unit", id, label: name } });
    return c.json(out({ id, name, parent_id: parentId ?? null }, 0), 201);
  })
  .patch("/:id", async (c) => {
    const b = object(await jsonBody(c));
    const t = c.get("tenant");
    const id = c.req.param("id");
    const cur = await first<UnitRow>(c.env.DB, "SELECT id, name, parent_id FROM org_units WHERE tenant_id = ? AND id = ?", t.id, id);
    if (!cur) throw notFound("no such unit");
    const name = optStr(b, "name", { min: 1, max: 100 });
    const parentId = b.parentId === null ? null : optStr(b, "parentId", { max: 64 });
    if (parentId) {
      if (!(await first(c.env.DB, "SELECT 1 FROM org_units WHERE tenant_id = ? AND id = ?", t.id, parentId))) throw invalid("parentId: no such unit");
      if (await cycles(c.env.DB, t.id, id, parentId)) throw conflict("a unit cannot be inside itself");
    }
    await run(c.env.DB, "UPDATE org_units SET name = coalesce(?, name), parent_id = CASE WHEN ? THEN ? ELSE parent_id END WHERE tenant_id = ? AND id = ?", name ?? null, parentId !== undefined ? 1 : 0, parentId ?? null, t.id, id);
    await audit(c, t.id, { action: "org.update", target: { type: "org-unit", id, label: name ?? cur.name } });
    const next = (await first<UnitRow>(c.env.DB, "SELECT id, name, parent_id FROM org_units WHERE tenant_id = ? AND id = ?", t.id, id))!;
    const members = (await first<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM user_org_units WHERE tenant_id = ? AND unit_id = ?", t.id, id))?.n ?? 0;
    return c.json(out(next, members));
  })
  .delete("/:id", async (c) => {
    const t = c.get("tenant");
    const id = c.req.param("id");
    if (!(await first(c.env.DB, "SELECT 1 FROM org_units WHERE tenant_id = ? AND id = ?", t.id, id))) throw notFound("no such unit");
    if (await first(c.env.DB, "SELECT 1 FROM org_units WHERE tenant_id = ? AND parent_id = ?", t.id, id)) throw conflict("the unit has units inside it");
    await run(c.env.DB, "DELETE FROM org_units WHERE tenant_id = ? AND id = ?", t.id, id);
    await audit(c, t.id, { action: "org.delete", target: { type: "org-unit", id } });
    return c.body(null, 204);
  });
