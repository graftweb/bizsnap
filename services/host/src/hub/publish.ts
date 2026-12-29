import type { Env } from "../env.js";
import type { Audience, HubEvent } from "./core.js";

interface HubStub {
  fetch(request: Request): Promise<Response>;
  publish(events: HubEvent[]): Promise<number>;
  disconnect(to: Audience): Promise<void>;
}

export function hubOf(env: Env, tenantId: string): HubStub | undefined {
  return env.HUB ? (env.HUB.get(env.HUB.idFromName(tenantId)) as unknown as HubStub) : undefined;
}

/** Sends live events to a tenant's sessions. Best effort: a client that misses one reloads on reconnect. */
export async function publish(env: Env, tenantId: string, ...events: HubEvent[]): Promise<void> {
  const hub = hubOf(env, tenantId);
  if (!hub || events.length === 0) return;
  await hub.publish(events).catch((e) => console.error("hub publish failed", tenantId, e));
}

/** Closes the live connections of users or sessions, after telling them why. */
export async function endLive(env: Env, tenantId: string, to: Audience, reason: "logout" | "password" | "disabled"): Promise<void> {
  const hub = hubOf(env, tenantId);
  if (!hub) return;
  await hub
    .publish([{ to, event: "session.ended", data: { reason } }])
    .then(() => hub.disconnect(to))
    .catch((e) => console.error("hub disconnect failed", tenantId, e));
}
