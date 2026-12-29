#!/usr/bin/env node
// Publishes the placeholder package "bizsnap" (scripts/release/placeholder/package): it reserves the unscoped name,
// so that `npx bizsnap` outside an app never runs someone else's package. Once, by hand, from an npm account that
// owns the bizsnap organization (npm login; npm asks for the two-factor code).
//
// Usage: node scripts/release/placeholder/publish.mjs [--dry-run]
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
if (args.some((a) => a !== "--dry-run")) {
  console.error("usage: publish.mjs [--dry-run]");
  process.exit(2);
}
const dryRun = args.includes("--dry-run");

const npm = (cmdArgs, options = {}) => spawnSync("npm", cmdArgs, { stdio: "inherit", ...options });
const quiet = (cmdArgs) => {
  const r = spawnSync("npm", cmdArgs, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : undefined;
};

const owner = quiet(["view", "bizsnap", "name"]);
if (owner) {
  console.log('"bizsnap" is on npm already; nothing to do. (npm view bizsnap)');
  process.exit(0);
}
if (!dryRun && !quiet(["whoami"])) {
  console.error("not logged in to npm: npm login");
  process.exit(1);
}

// From a copy, so that the repository's npm settings and workspaces play no part.
const work = mkdtempSync(join(tmpdir(), "bizsnap-placeholder-"));
try {
  cpSync(new URL("./package", import.meta.url), work, { recursive: true });
  const r = npm(["publish", "--access", "public", ...(dryRun ? ["--dry-run"] : [])], { cwd: work });
  if (r.status !== 0) process.exit(r.status ?? 1);
  console.log(dryRun ? "Dry run done: run it again without --dry-run to publish." : 'Published "bizsnap". Check: npm view bizsnap');
} finally {
  rmSync(work, { recursive: true, force: true });
}
