#!/usr/bin/env node
/*
 * Backs up a deployment of scripts/deploy.mjs into backups/<name>/<time>/ (ignored by git):
 *
 *   npm run backup -- --env <name>              D1 as SQL (wrangler d1 export) and the list of R2 objects
 *   npm run backup -- --env <name> --download   also every R2 object, checked against its listed size
 *
 * Same settings as the deploy script (.deploy/<name>.json or environment variables); listing and downloading R2
 * needs CLOUDFLARE_API_TOKEN (R2 read) and CLOUDFLARE_ACCOUNT_ID. --out <dir> writes elsewhere, --skip-d1 and
 * --skip-r2 leave a part out. The backup holds password hashes and sealed signing keys: keep it private.
 * KEY_ENCRYPTION_KEY is not in it, and without that key the signing keys in it cannot be used: keep the key
 * offline, apart from the backups. services/host/DEPLOY.md §9 explains how to restore.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { resolveConfig } from "./deploy/config.mjs";
import { getObject, listObjects, stamp } from "./deploy/r2.mjs";

const root = new URL("..", import.meta.url).pathname;
const { values: flags } = parseArgs({
  options: {
    env: { type: "string" },
    config: { type: "string" },
    out: { type: "string" },
    download: { type: "boolean", default: false },
    "skip-d1": { type: "boolean", default: false },
    "skip-r2": { type: "boolean", default: false },
  },
});

function fail(message) {
  console.error("\n" + message);
  process.exit(1);
}

if (!flags.env) fail("usage: npm run backup -- --env <name> [--download] [--out <dir>] [--skip-d1] [--skip-r2]");
const file = flags.config ?? join(root, ".deploy", flags.env + ".json");
let cfg;
try {
  cfg = resolveConfig(flags.env, existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}, process.env);
} catch (e) {
  fail(e.message);
}

const at = new Date();
const dir = resolve(flags.out ?? join(root, "backups", cfg.name, stamp(at)));
mkdirSync(dir, { recursive: true, mode: 0o700 });
const summary = { deployment: cfg.name, worker: cfg.workerName, at: at.toISOString() };
console.log(`backup of "${cfg.name}" into ${dir}`);

if (!flags["skip-d1"]) {
  console.log(`\n▸ D1 ${cfg.d1Name}`);
  const out = join(dir, "d1.sql");
  const r = spawnSync(join(root, "node_modules/.bin/wrangler"), ["d1", "export", cfg.d1Name, "--remote", "--output", out, "--skip-confirmation"], {
    cwd: join(root, "services/host"),
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    stdio: ["ignore", "inherit", "inherit"],
  });
  if (r.status !== 0 || !existsSync(out)) fail("the D1 export failed");
  summary.d1 = { file: "d1.sql", bytes: readFileSync(out).byteLength };
}

if (!flags["skip-r2"]) {
  console.log(`\n▸ R2 ${cfg.r2Bucket}`);
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID ?? cfg.accountId;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !token) fail("listing R2 needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (or --skip-r2)");
  const objects = await listObjects({ accountId, token, bucket: cfg.r2Bucket });
  writeFileSync(join(dir, "r2-objects.json"), JSON.stringify(objects, null, 2) + "\n", { mode: 0o600 });
  const bytes = objects.reduce((n, o) => n + (o.size ?? 0), 0);
  console.log(`  ${objects.length} objects, ${bytes} bytes listed`);
  summary.r2 = { file: "r2-objects.json", objects: objects.length, bytes };
  if (flags.download) {
    let done = 0;
    for (const o of objects) {
      const data = await getObject({ accountId, token, bucket: cfg.r2Bucket, key: o.key });
      if (typeof o.size === "number" && data.byteLength !== o.size) fail(`${o.key}: got ${data.byteLength} bytes, listed ${o.size}`);
      const path = join(dir, "r2", o.key);
      if (!path.startsWith(join(dir, "r2") + "/")) fail(`${o.key}: not a plain key`);
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      writeFileSync(path, data, { mode: 0o600 });
      if (++done % 50 === 0) console.log(`  ${done}/${objects.length}`);
    }
    console.log(`  downloaded ${done} objects into r2/`);
    summary.r2.downloaded = "r2/";
  }
}

writeFileSync(join(dir, "backup.json"), JSON.stringify(summary, null, 2) + "\n", { mode: 0o600 });
console.log(`
done: ${dir}
This backup holds password hashes and sealed signing keys: keep it private.
KEY_ENCRYPTION_KEY is not in it. Without that key no tenant can sign again after a restore: keep it offline, apart from the backups.`);
