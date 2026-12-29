import platformPackage from "@bizsnap/platform/dist/bizsnap.platform.rootstock";
import { createApp } from "./app.js";
import type { Env } from "./env.js";
import { withShellHeaders } from "./shell-headers.js";

export type { Env } from "./env.js";
export type { BizSnapClaims } from "./claims.js";
export { Installer } from "./installer-object.js";
export { Hub } from "./hub/object.js";

const app = createApp({ platformPackage: async () => new Uint8Array(platformPackage) });

export default {
  async fetch(request: Request, env: Env & { ASSETS?: Fetcher }, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === "/api" || path.startsWith("/api/") || path.startsWith("/host/")) return app.fetch(request, env, ctx);
    // The Shell: static files, and index.html for every other path (its router binds them), with the page's
    // security headers. Hashed files under /assets/ do not come through here (run_worker_first).
    if (env.ASSETS) return withShellHeaders(await env.ASSETS.fetch(request), { runtimeOrigin: env.GRAFT_RUNTIME_ORIGIN, rootstockUrl: env.ROOTSTOCK_URL, https: url.protocol === "https:" });
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env & { ASSETS?: Fetcher }>;
