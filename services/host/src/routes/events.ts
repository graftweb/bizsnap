import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { HttpError } from "../errors.js";
import { hubOf } from "../hub/publish.js";
import { authed } from "../middleware.js";

/** GET /api/events: the session's live events (SSE), from the tenant's hub. */
export const eventRoutes = new Hono<AppEnv>().use("*", authed).get("/", async (c) => {
  const hub = hubOf(c.env, c.get("tenant").id);
  if (!hub) throw new HttpError(501, "E_UNSUPPORTED", "live events are not configured (no HUB binding)");
  const url = new URL("https://hub/connect");
  url.searchParams.set("user", c.get("user").id);
  url.searchParams.set("session", c.get("sessionHash"));
  const last = c.req.header("last-event-id");
  return hub.fetch(new Request(url, { headers: last ? { "last-event-id": last } : {} }));
});
