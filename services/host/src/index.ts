import { createApp } from "./app.js";
import type { Env } from "./env.js";

export type { Env } from "./env.js";
export type { BizSnapClaims } from "./claims.js";
export { Installer } from "./installer-object.js";

const app = createApp();

export default {
  fetch(request: Request, env: Env & { ASSETS?: Fetcher }, ctx: ExecutionContext): Response | Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === "/api" || path.startsWith("/api/") || path.startsWith("/host/")) return app.fetch(request, env, ctx);
    // The Shell: static files, and index.html for every other path (its router binds them).
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env & { ASSETS?: Fetcher }>;
