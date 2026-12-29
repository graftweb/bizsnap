import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env.js";
import { HubCore, PING_MS, type Audience, type HubEvent } from "./core.js";

/** A tenant's live event hub: the SSE connections of its sessions. */
export class Hub extends DurableObject<Env> {
  private core = new HubCore();
  private timer: ReturnType<typeof setInterval> | undefined;

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const user = url.searchParams.get("user");
    const session = url.searchParams.get("session");
    if (!user || !session) return new Response("bad request", { status: 400 });
    const stream = this.core.connect(user, session, request.headers.get("last-event-id") ?? undefined);
    this.timer ??= setInterval(() => {
      this.core.tick();
      if (this.core.size === 0 && this.timer) {
        clearInterval(this.timer);
        this.timer = undefined;
      }
    }, PING_MS);
    return new Response(stream, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
  }

  async publish(events: HubEvent[]): Promise<number> {
    return this.core.publish(events);
  }

  async disconnect(to: Audience): Promise<void> {
    this.core.disconnect(to);
  }
}
