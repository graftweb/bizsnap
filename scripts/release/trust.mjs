#!/usr/bin/env node
// Sets up npm Trusted Publishing for every published package: publish.yml of graftweb/bizsnap may then publish them
// with GitHub's OIDC token, with no npm token anywhere. Once, after the first publish (first-publish.mjs): npm only
// trusts a publisher for packages that exist. CONTRIBUTING.md, "Releases".
//
// Usage: node scripts/release/trust.mjs [--dry-run] [--environment <name>]
//   --dry-run       print the npm commands, change nothing
//   --environment   also require this GitHub Actions environment; publish.yml's job must then name it
//                   (environment: <name>), or npm refuses its publish
// Needs npm 11.15.0 or later (npm trust), logged in (npm login) as an owner of the bizsnap organization, with
// two-factor authentication on the account. npm asks for it on the first package; on the web page, allow skipping
// it for the next 5 minutes, and the other packages go through without asking again. npm keeps one trusted publisher
// per package and refuses another: for a package set up already, the run reports a failure and goes on with the
// others (see it with npm trust list <package>).
import { spawnSync } from "node:child_process";
import { PACKAGES } from "./packages.mjs";

const REPOSITORY = "graftweb/bizsnap";
const WORKFLOW = "publish.yml";
const MIN_NPM = [11, 15, 0];

const usage = "usage: trust.mjs [--dry-run] [--environment <name>]";
const args = process.argv.slice(2);
let dryRun = false;
let environment;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--dry-run") dryRun = true;
  else if (a === "--environment" || a === "--env") environment = args[++i];
  else if (a.startsWith("--environment=")) environment = a.slice("--environment=".length);
  else fail(usage);
}
if ((args.includes("--environment") || args.includes("--env")) && !environment) fail("--environment needs a name");

function fail(message) {
  console.error(message);
  process.exit(2);
}

const quiet = (cmdArgs) => {
  const r = spawnSync("npm", cmdArgs, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : undefined;
};

const npmVersion = quiet(["--version"]) ?? "";
const [major = 0, minor = 0, patch = 0] = npmVersion.split(/[.-]/).map(Number);
const atLeast = major !== MIN_NPM[0] ? major > MIN_NPM[0] : minor !== MIN_NPM[1] ? minor > MIN_NPM[1] : patch >= MIN_NPM[2];
if (!atLeast && !dryRun) fail("npm trust needs npm " + MIN_NPM.join(".") + " or later (this is " + (npmVersion || "none") + "): npm install -g npm@latest");

const commands = PACKAGES.map((p) => [
  "trust",
  "github",
  p.name,
  "--file",
  WORKFLOW,
  "--repository",
  REPOSITORY,
  ...(environment ? ["--environment", environment] : []),
  "--allow-publish",
  "--yes",
]);

if (dryRun) {
  if (!atLeast) console.warn("Note: npm " + (npmVersion || "(none)") + " has no npm trust; " + MIN_NPM.join(".") + " or later is needed to run these.");
  for (const c of commands) console.log("npm " + c.join(" "));
  process.exit(0);
}

const who = quiet(["whoami"]);
if (!who) fail("not logged in to npm: npm login (as an owner of the bizsnap organization), then run this again");
console.log("Trusting " + REPOSITORY + " " + WORKFLOW + (environment ? " (environment " + environment + ")" : "") + " to publish, as " + who);

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
let failed = 0;
for (const [i, c] of commands.entries()) {
  const name = PACKAGES[i].name;
  if (!quiet(["view", name, "name"])) {
    console.error(name + " is not on npm yet: publish it first (first-publish.mjs)");
    failed++;
    continue;
  }
  console.log("$ npm " + c.join(" "));
  const r = spawnSync("npm", c, { stdio: "inherit" });
  if (r.status !== 0) {
    console.error("npm trust failed for " + name + " (if it has a trusted publisher already, npm keeps it: npm trust list " + name + ")");
    failed++;
  }
  // npm asks for a pause between calls, against its rate limit.
  if (i < commands.length - 1) sleep(2000);
}
if (failed) {
  console.error(failed + " package(s) not set up; fix the cause and run this again (the ones set up are left as they are).");
  process.exit(1);
}
console.log("Done. Check one: npm trust list @bizsnap/cli");
