#!/usr/bin/env node
// The first publish of the npm packages, by hand on a maintainer's machine: npm asks for the account's two-factor
// authentication, which a workflow cannot answer, and Trusted Publishing (trust.mjs) can only be set up for packages
// that exist. Later releases are published by publish.yml (CONTRIBUTING.md, "Releases").
//
// Builds the assets of HEAD in a temporary git worktree, so the checkout is left as it is, with the same build and
// checks as release.yml (build-assets.sh: versions, build, type check, unit tests, the tarballs and their contents, a
// trial app made from them), then publishes the tarballs in dependency order. Versions already on npm are skipped,
// so a run that stopped part-way can be run again.
//
// Usage: node scripts/release/first-publish.mjs <version> [--dry-run] [--otp <code>]
//   --dry-run   build and check everything, then npm publish --dry-run (nothing is published; no login needed)
//   --otp       a one-time password for npm publish. A code is valid for a short time only, so it may run out
//               before the last package; without --otp, npm asks for each package when it needs a code (or opens
//               a browser to confirm).
// Needs Node.js 22 or later, npm 11 and git; be logged in to npm (npm login) as an owner of the bizsnap organization.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PACKAGES, tarball } from "./packages.mjs";

const usage = "usage: first-publish.mjs <version> [--dry-run] [--otp <code>]";
const args = process.argv.slice(2);
let version;
let dryRun = false;
let otp;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--dry-run") dryRun = true;
  else if (a === "--otp") otp = args[++i];
  else if (a.startsWith("--otp=")) otp = a.slice("--otp=".length);
  else if (!a.startsWith("-") && version === undefined) version = a.replace(/^v/, "");
  else fail(usage);
}
if (!version || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) fail(usage + "\n  e.g. first-publish.mjs 0.1.0 --dry-run");
if (args.includes("--otp") && !otp) fail("--otp needs the code");
const distTag = version.includes("-") ? "next" : "latest";

function fail(message) {
  console.error(message);
  process.exit(2);
}

function run(cwd, cmd, cmdArgs, { quiet = false } = {}) {
  if (!quiet) console.log("$ " + [cmd, ...cmdArgs].join(" "));
  const r = spawnSync(cmd, cmdArgs, { cwd, stdio: quiet ? ["ignore", "pipe", "pipe"] : "inherit", encoding: "utf8" });
  if (r.error) throw r.error;
  return r;
}

function must(cwd, cmd, cmdArgs) {
  const r = run(cwd, cmd, cmdArgs);
  if (r.status !== 0) throw new Error(cmd + " " + cmdArgs.join(" ") + " failed");
}

const out = (cwd, cmd, cmdArgs) => {
  const r = run(cwd, cmd, cmdArgs, { quiet: true });
  return r.status === 0 ? r.stdout.trim() : undefined;
};

// Tools.
const [nodeMajor] = process.versions.node.split(".").map(Number);
if (nodeMajor < 22) fail("Node.js 22 or later is needed (this is " + process.versions.node + ")");
const npmVersion = out(process.cwd(), "npm", ["--version"]);
if (!npmVersion || Number(npmVersion.split(".")[0]) < 11) fail("npm 11 is needed (this is " + (npmVersion ?? "none") + "): npm install -g npm@11");

const root = fileURLToPath(new URL("../..", import.meta.url));
const commit = out(root, "git", ["rev-parse", "HEAD"]);
if (!commit) fail("not a git checkout: " + root);
if (out(root, "git", ["status", "--porcelain"])) console.warn("Note: the checkout has uncommitted changes; they are not published (the build is of HEAD, " + commit.slice(0, 12) + ").");

// Who publishes.
const who = out(root, "npm", ["whoami"]);
if (!who) {
  if (!dryRun) fail("not logged in to npm: npm login (as an owner of the bizsnap organization), then run this again");
  console.warn("Note: not logged in to npm; a dry run does not need it, publishing does (npm login).");
}

const work = mkdtempSync(join(tmpdir(), "bizsnap-first-publish-"));
const src = join(work, "src");
const assets = join(work, "assets");
console.log("Building " + version + " of " + commit.slice(0, 12) + " in " + src + (who ? ", publishing as " + who : "") + (dryRun ? " (dry run)" : ""));

let code = 0;
try {
  must(root, "git", ["worktree", "add", "--detach", src, commit]);
  must(src, "sh", ["scripts/release/build-assets.sh", version, assets]);

  // The tarballs are the ones build-assets.sh checked and listed in SHA256SUMS.
  const sums = new Map(
    readFileSync(join(assets, "SHA256SUMS"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [sum, file] = line.split(/\s+\*?/);
        return [file, sum];
      }),
  );
  for (const p of PACKAGES) {
    const file = tarball(p.name, version);
    const path = join(assets, file);
    if (!existsSync(path)) throw new Error("no " + file + " in " + assets);
    if (createHash("sha256").update(readFileSync(path)).digest("hex") !== sums.get(file)) throw new Error(file + " does not match SHA256SUMS");
  }

  for (const p of PACKAGES) {
    if (out(root, "npm", ["view", p.name + "@" + version, "version"]) === version) {
      console.log(p.name + "@" + version + " is on npm already");
      continue;
    }
    const publishArgs = ["publish", join(assets, tarball(p.name, version)), "--access", "public", "--tag", distTag];
    if (dryRun) publishArgs.push("--dry-run");
    if (otp) publishArgs.push("--otp", otp);
    must(root, "npm", publishArgs);
  }

  if (dryRun) console.log("\nDry run done: " + version + " builds, passes its checks and would publish. Run it again without --dry-run to publish.");
  else {
    console.log("\nPublished " + version + ". Check: npm view @bizsnap/cli@" + version);
    console.log("Next: set up Trusted Publishing (node scripts/release/trust.mjs), and tag v" + version + " on " + commit.slice(0, 12) + " (CONTRIBUTING.md, \"Releases\").");
  }
  console.log("The tarballs are kept in " + assets);
} catch (e) {
  console.error("first-publish.mjs: " + e.message);
  code = 1;
} finally {
  run(root, "git", ["worktree", "remove", "--force", src], { quiet: true });
  if (code !== 0 && existsSync(assets)) console.error("The tarballs built so far are in " + assets);
}
process.exit(code);
