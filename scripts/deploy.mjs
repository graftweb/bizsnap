#!/usr/bin/env node
/*
 * Deploys the host Worker (services/host) to Cloudflare, as services/host/DEPLOY.md describes, and checks it:
 *
 *   npm run deploy -- --env <name>            create what is missing, migrate, build, deploy, check
 *   npm run deploy -- --env <name> --dry-run  resolve the configuration and bundle, change nothing
 *   npm run deploy -- --env <name> --check    only the read-only checks
 *
 * Settings come from .deploy/<name>.json (ignored by git; --config <file> for another) and from environment
 * variables, which override it (scripts/deploy/config.mjs lists them). Secrets come only from the environment and
 * are never printed. Every step can be run again: resources and secrets that exist are kept.
 *
 * Other flags: --skip-build, --update-secrets (also replace OPERATOR_KEY and ROOTSTOCK_OPERATOR_KEY when they are
 * set; KEY_ENCRYPTION_KEY is never replaced), --no-platform (do not update the tenants' platform app).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { readOnlyChecks, describe, request, waitForBuild } from "./deploy/checks.mjs";
import { parseJsonc, resolveConfig, secretsToSet, wranglerConfig } from "./deploy/config.mjs";

const root = new URL("..", import.meta.url).pathname;
const hostDir = join(root, "services/host");
const { values: flags } = parseArgs({
  options: {
    env: { type: "string" },
    config: { type: "string" },
    "dry-run": { type: "boolean", default: false },
    check: { type: "boolean", default: false },
    "skip-build": { type: "boolean", default: false },
    "update-secrets": { type: "boolean", default: false },
    "no-platform": { type: "boolean", default: false },
  },
});

function fail(message) {
  console.error("\n" + message);
  process.exit(1);
}

if (!flags.env) fail("usage: npm run deploy -- --env <name> [--dry-run | --check] [--skip-build] [--update-secrets] [--no-platform]");
const configFile = flags.config ?? join(root, ".deploy", flags.env + ".json");
const fileConfig = existsSync(configFile) ? JSON.parse(readFileSync(configFile, "utf8")) : {};
let cfg;
try {
  cfg = resolveConfig(flags.env, fileConfig, process.env);
} catch (e) {
  fail(e.message);
}

const step = (s) => console.log("\n▸ " + s);

// Tells this deployment's Worker from the previous one (/api/health answers it): the commit and the time.
const commit = spawnSync("git", ["rev-parse", "--short=10", "HEAD"], { cwd: root, encoding: "utf8" }).stdout?.trim();
cfg.buildId = `${commit || "nogit"}-${Date.now().toString(36)}`;

/** Runs wrangler in services/host. Output is shown unless `capture`; then stdout and stderr are returned. */
function wrangler(args, { capture = false, allowFail = false } = {}) {
  const r = spawnSync(join(root, "node_modules/.bin/wrangler"), args, {
    cwd: hostDir,
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    stdio: capture ? ["ignore", "pipe", "pipe"] : ["ignore", "inherit", "inherit"],
    encoding: "utf8",
  });
  const out = { code: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  if (out.code !== 0 && !allowFail) fail(`wrangler ${args[0]} ${args[1] ?? ""} failed` + (capture ? ":\n" + out.stderr + out.stdout : ""));
  return out;
}

/** The first JSON value in a command's output (wrangler may print a banner before it). */
function jsonOf(text) {
  const i = text.search(/[[{]/);
  if (i < 0) throw new Error("no JSON in: " + text.slice(0, 200));
  return JSON.parse(text.slice(i));
}

function findD1() {
  const r = wrangler(["d1", "list", "--json"], { capture: true, allowFail: flags["dry-run"] });
  if (r.code !== 0) return undefined;
  return jsonOf(r.stdout).find((d) => d.name === cfg.d1Name)?.uuid;
}

function ensureResources() {
  step(`D1 database ${cfg.d1Name}`);
  let id = findD1();
  if (id) console.log("  exists: " + id);
  else {
    wrangler(["d1", "create", cfg.d1Name]);
    id = findD1();
    if (!id) fail("the D1 database was created but is not listed");
    console.log("  created: " + id);
  }
  step(`R2 bucket ${cfg.r2Bucket}`);
  const info = wrangler(["r2", "bucket", "info", cfg.r2Bucket, "--json"], { capture: true, allowFail: true });
  if (info.code === 0) console.log("  exists");
  else if (/not exist|10006|not found/i.test(info.stderr + info.stdout)) {
    wrangler(["r2", "bucket", "create", cfg.r2Bucket]);
    console.log("  created");
  } else fail("could not look up the R2 bucket:\n" + info.stderr + info.stdout);
  return id;
}

/** Names of the Worker's secrets; none when the Worker does not exist yet. */
function existingSecrets(configPath) {
  const r = wrangler(["secret", "list", "--format", "json", "-c", configPath], { capture: true, allowFail: true });
  if (r.code === 0) return jsonOf(r.stdout).map((s) => s.name);
  if (/10007|does not exist|not found/i.test(r.stderr + r.stdout)) return [];
  fail("could not list the Worker's secrets:\n" + r.stderr + r.stdout);
}

async function updatePlatform() {
  step("the tenants' platform app");
  // Until every request reaches the new version, an update can deploy the platform app of the previous one.
  try {
    await waitForBuild(cfg.opsUrl, cfg.buildId);
  } catch (e) {
    fail(e.message);
  }
  console.log("  build " + cfg.buildId + " answers");
  const op = { authorization: "Bearer " + process.env.OPERATOR_KEY };
  let cursor;
  let n = 0;
  do {
    const r = await request(cfg.opsUrl + "/api/operator/tenants?limit=200" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""), { headers: op });
    if (r.status !== 200) fail("listing the tenants failed: " + describe(r));
    for (const t of r.json.items) {
      let p;
      for (let i = 0; i < 5; i++) {
        p = await request(`${cfg.opsUrl}/api/operator/tenants/${t.id}/platform`, { method: "POST", headers: op });
        if (p.status !== 200 || p.json.build === cfg.buildId) break;
        console.log(`  ${t.id}: answered by the build ${p.json.build}, again`);
      }
      if (p.status !== 200) fail(`${t.id}: ${describe(p)}`);
      if (p.json.build !== cfg.buildId) fail(`${t.id}: the platform app was deployed by the build ${p.json.build}, not ${cfg.buildId}`);
      console.log(`  ${t.id}: ${p.json.version} (${p.json.deployment})`);
      n++;
    }
    cursor = r.json.cursor;
  } while (cursor);
  if (!n) console.log("  no tenants yet");
}

async function check() {
  step("read-only checks against " + cfg.opsUrl);
  // After a deployment, the checks wait for its build; --check alone takes whichever answers.
  const ok = await readOnlyChecks({ opsUrl: cfg.opsUrl, tenantUrl: cfg.tenantUrl, tenantHeader: cfg.tenantHeader, rootstockUrl: cfg.rootstockUrl, operatorKey: process.env.OPERATOR_KEY, build: flags.check ? undefined : cfg.buildId });
  if (!ok) fail("the checks failed");
}

async function main() {
  if (cfg.tenantHeader) console.log('"header" mode: a preview whose callers pick their tenant; never use it for production');
  console.log(`deployment "${cfg.name}": Worker ${cfg.workerName}, ${cfg.tenantMode} mode, ${cfg.tenantMode === "subdomain" ? "*." + cfg.baseDomain : cfg.publicUrl}, Rootstock ${cfg.rootstockUrl}, placement ${cfg.placement}, new tenants' location ${cfg.defaultTenantLocation ?? "none"}`);
  if (flags.check) return check();
  if (!flags["dry-run"] && !process.env.CLOUDFLARE_API_TOKEN) console.log("(no CLOUDFLARE_API_TOKEN: wrangler uses its own login)");

  let d1Id = flags["dry-run"] ? findD1() : ensureResources();
  if (!d1Id) {
    console.log(`(the D1 database ${cfg.d1Name} was not found or could not be looked up: the dry run uses a placeholder id)`);
    d1Id = "00000000-0000-0000-0000-000000000000";
  }
  const configPath = join(hostDir, `wrangler.deploy-${cfg.name}.json`);
  writeFileSync(configPath, JSON.stringify(wranglerConfig(parseJsonc(readFileSync(join(hostDir, "wrangler.jsonc"), "utf8")), cfg, d1Id), null, 2) + "\n");
  step("wrangler configuration: " + configPath.slice(root.length));

  if (!flags["skip-build"]) {
    step("build");
    // The Shell frames its apps from the runtime the Worker's CSP allows.
    const b = spawnSync("npm", ["run", "build"], { cwd: root, stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, VITE_GRAFT_RUNTIME: cfg.graftRuntimeOrigin } });
    if (b.status !== 0) fail("the build failed");
  }

  if (flags["dry-run"]) {
    step("bundle (dry run)");
    wrangler(["deploy", "--dry-run", "-c", configPath]);
    console.log("\nnothing was changed.");
    return;
  }

  step("D1 migrations");
  wrangler(["d1", "migrations", "apply", "DB", "--remote", "-c", configPath]);

  step("secrets");
  let secrets;
  try {
    secrets = secretsToSet(existingSecrets(configPath), process.env, { update: flags["update-secrets"] });
  } catch (e) {
    fail(e.message);
  }
  const names = Object.keys(secrets);
  console.log(names.length ? "  to upload: " + names.join(", ") : "  all set, kept");

  step("deploy");
  const dir = mkdtempSync(join(tmpdir(), "bizsnap-deploy-"));
  const secretsFile = join(dir, "secrets.json");
  try {
    if (names.length) writeFileSync(secretsFile, JSON.stringify(secrets), { mode: 0o600 });
    wrangler(["deploy", "-c", configPath, ...(names.length ? ["--secrets-file", secretsFile] : [])]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  if (!flags["no-platform"]) {
    if (process.env.OPERATOR_KEY) await updatePlatform();
    else console.log("\n(no OPERATOR_KEY in the environment: the tenants' platform app is not updated)");
  }
  await check();
  console.log("\ndone.");
}

main().catch((e) => fail(e.stack ?? String(e)));
