#!/usr/bin/env node
/*
 * The whole stack on this machine, in one command:
 *
 *   npm run dev:full            Rootstock (rootstock serve), the host backend (wrangler dev) and the Shell (vite)
 *   npm run dev:full -- --reset  start from empty data
 *
 * Data and generated keys stay in .dev/ (ignored by git). The first run creates the tenant "dev" with the
 * administrator admin / bizsnap-admin. Ctrl-C stops everything.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const dev = join(root, ".dev");
const args = new Set(process.argv.slice(2));
const PORTS = { rootstock: Number(process.env.ROOTSTOCK_PORT ?? 8787), host: Number(process.env.HOST_PORT ?? 8790), shell: Number(process.env.SHELL_PORT ?? 5180) };
const ROOTSTOCK = `http://localhost:${PORTS.rootstock}`;
const HOST = `http://localhost:${PORTS.host}`;
const SHELL = `http://localhost:${PORTS.shell}`;
const TENANT = process.env.BIZSNAP_TENANT ?? "dev";
const ADMIN = { login: "admin", name: "Admin", password: "bizsnap-admin", mustChangePassword: false };

if (args.has("--reset")) rmSync(dev, { recursive: true, force: true });
mkdirSync(dev, { recursive: true });

/** Keys generated once and kept in .dev/keys.json. */
const keysFile = join(dev, "keys.json");
const keys = existsSync(keysFile)
  ? JSON.parse(readFileSync(keysFile, "utf8"))
  : { rootstockOperator: randomBytes(24).toString("base64url"), hostOperator: randomBytes(24).toString("base64url"), kek: randomBytes(36).toString("base64url") };
writeFileSync(keysFile, JSON.stringify(keys, null, 2) + "\n", { mode: 0o600 });

const children = [];
function run(name, cmd, argv, opts = {}) {
  const p = spawn(cmd, argv, { cwd: opts.cwd ?? root, env: { ...process.env, ...opts.env }, stdio: ["ignore", "pipe", "pipe"] });
  const prefix = `[${name}] `;
  const out = (stream, chunk) => {
    for (const line of String(chunk).split("\n")) if (line.trim()) stream.write(prefix + line + "\n");
  };
  p.stdout.on("data", (c) => out(process.stdout, c));
  p.stderr.on("data", (c) => out(process.stderr, c));
  p.on("exit", (code) => {
    if (!stopping) {
      console.error(prefix + "exited with " + code + "; stopping");
      stop(1);
    }
  });
  children.push(p);
  return p;
}

let stopping = false;
function stop(code = 0) {
  stopping = true;
  for (const p of children) p.kill("SIGTERM");
  setTimeout(() => process.exit(code), 500);
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

async function waitFor(url, what, ms = 60_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return;
    } catch {
      // not yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(what + " did not start at " + url);
}

const bin = (name) => join(root, "node_modules", ".bin", name);

/** Fails when something already listens on a port: it would be talked to instead of the process started here. */
function assertFree(port, what) {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once("error", () => reject(new Error(`port ${port} (${what}) is taken; stop what uses it, or set ${what.toUpperCase()}_PORT`)));
    srv.listen(port, "127.0.0.1", () => srv.close(() => resolve()));
  });
}

async function main() {
  await assertFree(PORTS.rootstock, "rootstock");
  await assertFree(PORTS.host, "host");
  await assertFree(PORTS.shell, "shell");
  if (!existsSync(join(root, "platform/bizsnap-platform/dist/bizsnap.platform.rootstock"))) {
    console.log("building the workspaces first (npm run build)…");
    await new Promise((resolve, reject) => spawn("npm", ["run", "build"], { cwd: root, stdio: "inherit" }).on("exit", (c) => (c === 0 ? resolve() : reject(new Error("build failed")))));
  }

  run("rootstock", bin("rootstock"), ["serve", "--single-process", "--port", String(PORTS.rootstock), "--data", join(dev, "rootstock"), "--url", ROOTSTOCK], { env: { ROOTSTOCK_OPERATOR_KEY: keys.rootstockOperator } });
  await waitFor(ROOTSTOCK + "/", "Rootstock");

  const hostDir = join(root, "services/host");
  const persist = join(dev, "wrangler");
  await new Promise((resolve, reject) =>
    spawn(bin("wrangler"), ["d1", "migrations", "apply", "DB", "--local", "--persist-to", persist], { cwd: hostDir, stdio: ["ignore", "ignore", "inherit"] }).on("exit", (c) => (c === 0 ? resolve() : reject(new Error("migrations failed")))),
  );
  const vars = { TENANT_MODE: "header", DEFAULT_TENANT: TENANT, ROOTSTOCK_URL: ROOTSTOCK, ISSUER_BASE: HOST, PUBLIC_URL: HOST, SHELL_ORIGINS: SHELL };
  const secrets = { OPERATOR_KEY: keys.hostOperator, ROOTSTOCK_OPERATOR_KEY: keys.rootstockOperator, KEY_ENCRYPTION_KEY: keys.kek };
  // wrangler dev reads secrets from .dev.vars next to wrangler.jsonc; it is ignored by git.
  writeFileSync(join(hostDir, ".dev.vars"), Object.entries(secrets).map(([k, v]) => `${k}=${v}`).join("\n") + "\n", { mode: 0o600 });
  run("host", bin("wrangler"), ["dev", "--port", String(PORTS.host), "--ip", "127.0.0.1", "--persist-to", persist, ...Object.entries(vars).flatMap(([k, v]) => ["--var", `${k}:${v}`])], { cwd: hostDir });
  await waitFor(HOST + "/api/auth/session", "the host backend");

  const created = await fetch(HOST + "/api/operator/tenants", {
    method: "POST",
    headers: { authorization: "Bearer " + keys.hostOperator, "content-type": "application/json" },
    body: JSON.stringify({ id: TENANT, name: "BizSnap Dev", admin: ADMIN }),
  });
  if (created.status === 201) {
    const body = await created.json();
    console.log(`created the tenant "${TENANT}"` + (body.platform?.installed ? " with the platform app" : ": the platform app failed: " + body.platform?.error));
  } else if (created.status === 409) {
    const body = await created.json().catch(() => ({}));
    // Rootstock knows the tenant but the host does not (its data was deleted on its own): start both from empty.
    if (body.error?.detail?.rootstock) console.error(`the tenant "${TENANT}" exists in Rootstock only; run npm run dev:full -- --reset`);
  } else console.error("creating the tenant failed:", created.status, await created.text());

  run("shell", bin("vite"), ["--port", String(PORTS.shell), "--strictPort"], { cwd: join(root, "apps/shell"), env: { VITE_BIZSNAP_API: "http", BIZSNAP_HOST_URL: HOST } });
  await waitFor(SHELL + "/", "the Shell");

  console.log(`
  BizSnap is running:
    Shell       ${SHELL}           sign in as ${ADMIN.login} / ${ADMIN.password}
    Host API    ${HOST}/api        operator key in .dev/keys.json (hostOperator)
    Rootstock   ${ROOTSTOCK}       operator key in .dev/keys.json (rootstockOperator)
  Ctrl-C stops everything; npm run dev:full -- --reset starts from empty data.
`);
  if (args.has("--ready-file")) writeFileSync(join(dev, "ready"), new Date().toISOString());
}

main().catch((e) => {
  console.error(e.message ?? e);
  stop(1);
});
