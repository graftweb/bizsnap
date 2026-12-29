import type { Ctx } from "./context.js";
import { clientIp } from "./context.js";
import { run } from "./db.js";

export interface AuditInput {
  action: string;
  actor?: { type: "user" | "app" | "operator" | "system"; id?: string; name?: string };
  appId?: string;
  target?: { type: string; id: string; label?: string };
  data?: Record<string, unknown>;
}

/** Records what happened in the tenant's host audit log. The actor defaults to the signed-in user. */
export async function audit(c: Ctx, tenantId: string, e: AuditInput): Promise<void> {
  const user = c.get("user");
  const actor = e.actor ?? (user ? { type: "user" as const, id: user.id, name: user.name } : { type: "system" as const });
  await run(
    c.env.DB,
    "INSERT INTO audit (tenant_id, at, action, actor_type, actor_id, actor_name, app_id, target, data, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    tenantId,
    Date.now(),
    e.action,
    actor.type,
    actor.id ?? null,
    actor.name ?? null,
    e.appId ?? null,
    e.target ? JSON.stringify(e.target) : null,
    e.data ? JSON.stringify(e.data) : null,
    clientIp(c) ?? null,
  );
}
