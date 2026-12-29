#!/usr/bin/env node
/*
 * An end-to-end check of a running host Worker, with a tenant of its own that it removes again:
 * create the tenant (operator key) → sign in → upload and install the fullstack template → read the catalog and
 * download the front end → call the backend through Rootstock → have the platform app push a notification
 * through the host (Rootstock → /host/v1 → live event) → uninstall → delete the tenant.
 *
 *   npm run smoke -- --env <name>      a deployment of scripts/deploy.mjs (same settings), OPERATOR_KEY from the environment
 *   npm run smoke -- --dev             the stack of npm run dev:full (its operator key is in .dev/keys.json)
 *   npm run smoke -- --url <url>       any other, in header mode (X-BizSnap-Tenant), like a local wrangler dev
 *
 * --keep leaves the tenant in place to look at it. Deployments in single mode have one tenant only: there is
 * nothing to create, so they are refused; previews in "header" mode work.
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { describe, request, steps } from "./deploy/checks.mjs";
import { resolveConfig } from "./deploy/config.mjs";

const root = new URL("..", import.meta.url).pathname;
const { values: flags } = parseArgs({
  options: {
    env: { type: "string" },
    config: { type: "string" },
    dev: { type: "boolean", default: false },
    url: { type: "string" },
    keep: { type: "boolean", default: false },
  },
});

function fail(message) {
  console.error("\n" + message);
  process.exit(1);
}

let opsUrl;
let tenantUrl;
let header = false;
let operatorKey = process.env.OPERATOR_KEY;
if (flags.env) {
  const file = flags.config ?? join(root, ".deploy", flags.env + ".json");
  let cfg;
  try {
    cfg = resolveConfig(flags.env, existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}, process.env);
  } catch (e) {
    fail(e.message);
  }
  if (cfg.tenantMode === "single") fail("a single-tenant deployment has no room for a test tenant; npm run deploy -- --env " + flags.env + " --check checks it without changes");
  ({ opsUrl, tenantUrl } = cfg);
  header = Boolean(cfg.tenantHeader);
} else if (flags.dev || flags.url) {
  opsUrl = (flags.url ?? "http://localhost:" + (process.env.HOST_PORT ?? 8790)).replace(/\/+$/, "");
  tenantUrl = () => opsUrl;
  header = true;
  if (flags.dev && !operatorKey) operatorKey = JSON.parse(readFileSync(join(root, ".dev/keys.json"), "utf8")).hostOperator;
} else fail("usage: npm run smoke -- (--env <name> | --dev | --url <url>) [--keep]");
if (!operatorKey) fail("OPERATOR_KEY is not set");

const tenant = "smoke-" + randomBytes(3).toString("hex");
const admin = { login: "smoke", name: "Smoke test", password: randomBytes(18).toString("base64url"), mustChangePassword: false };
const base = tenantUrl(tenant);
const origin = new URL(base).origin;
const op = { authorization: "Bearer " + operatorKey };
let cookie = "";
let userId = "";

/** A call of the tenant's API as the signed-in administrator. */
function api(path, init = {}) {
  const headers = { ...(header ? { "x-bizsnap-tenant": tenant } : {}), ...(cookie ? { cookie } : {}), ...init.headers };
  if (init.json !== undefined) headers["content-type"] = "application/json";
  if ((init.method ?? "GET") !== "GET") headers.origin = origin;
  return request(base + path, { method: init.method ?? "GET", headers, body: init.json !== undefined ? JSON.stringify(init.json) : init.body });
}

function expectStatus(r, status) {
  if (r.status !== status) throw new Error(describe(r));
  return r.json;
}

async function waitJob(id) {
  const until = Date.now() + 180_000;
  for (;;) {
    const job = expectStatus(await api("/api/admin/jobs/" + id), 200);
    if (job.status !== "running") {
      if (job.status !== "succeeded") throw new Error(`job ${job.status}: ` + JSON.stringify(job.steps.filter((s) => s.error)));
      return job;
    }
    if (Date.now() > until) throw new Error("the job is still running after 3 minutes");
    await new Promise((r) => setTimeout(r, 1000));
  }
}

/** The fullstack template, packed as an administrator would get it. */
function pack() {
  const template = join(root, "templates/fullstack");
  if (!existsSync(join(template, "apps/example.inventory.web.graft"))) execFileSync("npm", ["run", "build", "-w", "@bizsnap/template-fullstack"], { cwd: root, stdio: ["ignore", "inherit", "inherit"] });
  if (!existsSync(join(root, "packages/cli/dist/bin.js"))) execFileSync("npm", ["run", "build", "-w", "@bizsnap/cli"], { cwd: root, stdio: ["ignore", "inherit", "inherit"] });
  const dir = mkdtempSync(join(tmpdir(), "bizsnap-smoke-"));
  for (const d of ["apps", "backends", "assets"]) if (existsSync(join(template, d))) cpSync(join(template, d), join(dir, "pkg", d), { recursive: true });
  writeFileSync(join(dir, "pkg", "bizsnap.json"), readFileSync(join(template, "bizsnap.json")));
  const file = join(dir, "inventory.bizsnap");
  execFileSync("node", [join(root, "packages/cli/dist/bin.js"), "pack", join(dir, "pkg"), "-o", file], { cwd: root, stdio: ["ignore", "ignore", "inherit"] });
  const bytes = readFileSync(file);
  rmSync(dir, { recursive: true, force: true });
  return { bytes, manifest: JSON.parse(readFileSync(join(template, "bizsnap.json"), "utf8")) };
}

let created = false;
let pkg;
let appId;
const ok = await steps([
  ["pack the fullstack template", () => {
    pkg = pack();
    appId = pkg.manifest.apps.find((a) => a.rootstock).id;
    return `${pkg.manifest.id} ${pkg.manifest.version}, ${pkg.bytes.length} bytes`;
  }],
  [`create the tenant ${tenant}`, async () => {
    const r = await request(opsUrl + "/api/operator/tenants", { method: "POST", headers: { ...op, "content-type": "application/json" }, body: JSON.stringify({ id: tenant, name: "Smoke test", admin }) });
    const body = expectStatus(r, 201);
    created = true;
    if (!body.platform?.installed) throw new Error("the platform app was not deployed: " + (body.platform?.error ?? "no platform package"));
    return "platform " + body.platform.version;
  }],
  ["sign in", async () => {
    const r = await api("/api/auth/login", { method: "POST", json: { login: admin.login, password: admin.password } });
    userId = expectStatus(r, 200).user.id;
    cookie = /(?:__Host-)?bizsnap_session=[^;]+/.exec(r.headers.get("set-cookie") ?? "")?.[0] ?? "";
    if (!cookie) throw new Error("no session cookie");
  }],
  ["upload", async () => {
    const r = await api("/api/admin/packages", { method: "POST", body: pkg.bytes, headers: { "content-type": "application/octet-stream" } });
    const up = expectStatus(r, 201);
    if (up.plan.blocking.length) throw new Error("blocked: " + up.plan.blocking.join("; "));
    pkg.plan = up.plan;
  }],
  ["install", async () => {
    const approve = pkg.plan.needsApproval.map((p) => `${p.appId} ${p.permission}`);
    const job = expectStatus(await api(`/api/admin/packages/${pkg.manifest.id}/install`, { method: "POST", json: { version: pkg.manifest.version, approve } }), 202);
    await waitJob(job.id);
  }],
  ["catalog and front end", async () => {
    const catalog = expectStatus(await api("/api/catalog"), 200);
    const app = catalog.packages.find((p) => p.id === pkg.manifest.id)?.apps.find((a) => a.appId === appId);
    if (!app) throw new Error(appId + " is not in the catalog");
    const graft = await api(new URL(app.url, base).pathname);
    expectStatus(graft, 200);
    return "revision " + catalog.revision;
  }],
  ["call the backend", async () => {
    const tok = expectStatus(await api("/api/rootstock-token", { method: "POST", json: { target: appId } }), 200);
    const r = await request(`${tok.gateway.replace(/\/+$/, "")}/${appId}/items`, { headers: { authorization: "Bearer " + tok.access_token } });
    const body = expectStatus(r, 200);
    if (!Array.isArray(body.items)) throw new Error("unexpected answer: " + r.text.slice(0, 200));
    return body.items.length + " item(s)";
  }],
  // The other direction: the platform app calls the host (/host/v1/push), which sends the event to this session.
  ["Rootstock → host: a notification arrives live", async () => {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 20_000);
    try {
      const events = await fetch(base + "/api/events", { headers: { cookie, ...(header ? { "x-bizsnap-tenant": tenant } : {}) }, signal: abort.signal });
      if (events.status !== 200 || !events.body) throw new Error("GET /api/events: HTTP " + events.status);
      const reader = events.body.getReader();
      const decoder = new TextDecoder();
      let text = "";
      while (!text.includes(": connected")) text += decoder.decode((await reader.read()).value ?? new Uint8Array());
      const title = "smoke " + tenant;
      const tok = expectStatus(await api("/api/rootstock-token", { method: "POST", json: { target: "bizsnap.platform" } }), 200);
      const sent = await request(`${tok.gateway.replace(/\/+$/, "")}/bizsnap.platform/notify`, { method: "POST", headers: { authorization: "Bearer " + tok.access_token, "content-type": "application/json" }, body: JSON.stringify({ to: [userId], title }) });
      expectStatus(sent, 202);
      for (;;) {
        const { value, done } = await reader.read();
        if (done) throw new Error("the event stream ended");
        text += decoder.decode(value);
        if (text.includes("event: notification") && text.includes(title)) break;
      }
      await reader.cancel();
    } catch (e) {
      if (abort.signal.aborted) throw new Error("no notification within 20 s: Rootstock could not reach the host's /host/v1 (see DEPLOY.md: Host and Rootstock in one Cloudflare account)");
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }],
  ["uninstall", async () => {
    const job = expectStatus(await api(`/api/admin/packages/${pkg.manifest.id}?purge=true`, { method: "DELETE" }), 202);
    await waitJob(job.id);
  }],
]);

if (created && !flags.keep) {
  const removed = await steps([
    ["delete the tenant", async () => expectStatus(await request(`${opsUrl}/api/operator/tenants/${tenant}`, { method: "DELETE", headers: op }), 204)],
  ]);
  if (!removed) console.error(`  the tenant ${tenant} is left; delete it with DELETE /api/operator/tenants/${tenant}`);
} else if (created) console.log(`  kept the tenant ${tenant}: sign in as ${admin.login} / ${admin.password} at ${base}`);
process.exit(ok ? 0 : 1);
