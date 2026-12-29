#!/usr/bin/env node
// Makes an app from a release's tarballs, outside the repository, as a developer would once they are on npm:
// bizsnap new fullstack, npm install, build, test and pack. The @bizsnap/* packages come from the tarballs (an app's
// direct dependencies on them, which also satisfy theirs on each other), everything else from the registry.
// Usage: node scripts/release/consumer.mjs <version> <dir with the tarballs>
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PACKAGES, tarball } from "./packages.mjs";

const [version, dir] = [process.argv[2]?.replace(/^v/, ""), process.argv[3]];
if (!version || !dir) {
  console.error("usage: consumer.mjs <version> <dir with the tarballs>");
  process.exit(2);
}
const specs = Object.fromEntries(PACKAGES.map((p) => [p.name, "file:" + resolve(dir, tarball(p.name, version))]));
const work = mkdtempSync(join(tmpdir(), "bizsnap-consumer-"));

function run(cwd, cmd, ...args) {
  console.log(`$ (${cwd}) ${cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit" });
  if (r.status !== 0) {
    console.error(`consumer.mjs: ${cmd} ${args.join(" ")} failed in ${cwd}`);
    process.exit(1);
  }
}

// Every @bizsnap/* package from the tarballs: the app's own dependencies, and through overrides the packages'
// dependencies on each other (such as @bizsnap/cli's on @bizsnap/manifest, which the app does not name), since this
// version is not on the registry yet.
const useTarballs = (file) => {
  const pkg = JSON.parse(readFileSync(file, "utf8"));
  for (const field of ["dependencies", "devDependencies"]) for (const dep of Object.keys(pkg[field] ?? {})) if (specs[dep]) pkg[field][dep] = specs[dep];
  pkg.overrides = { ...pkg.overrides, ...specs };
  writeFileSync(file, JSON.stringify(pkg, null, 2) + "\n");
};

const tools = join(work, "tools");
run(work, "mkdir", "tools");
writeFileSync(join(tools, "package.json"), JSON.stringify({ name: "tools", private: true, dependencies: { "@bizsnap/cli": specs["@bizsnap/cli"] }, overrides: specs }, null, 2) + "\n");
run(tools, "npm", "install", "--no-audit", "--no-fund");

const bizsnap = join(tools, "node_modules", ".bin", "bizsnap");
run(work, bizsnap, "new", "fullstack", "trial", "--id", "acme.trial");
const app = join(work, "trial");
const written = JSON.parse(readFileSync(join(app, "package.json"), "utf8"));
for (const [field, dep] of [["dependencies", "@bizsnap/sdk"], ["devDependencies", "@bizsnap/cli"]]) {
  if (written[field]?.[dep] !== "^" + version) {
    console.error(`consumer.mjs: bizsnap new wrote ${dep} ${written[field]?.[dep]} in ${field}, not ^${version}`);
    process.exit(1);
  }
}
useTarballs(join(app, "package.json"));
run(app, "npm", "install", "--no-audit", "--no-fund");
run(app, "npm", "run", "build");
run(app, "npm", "test");
// The app's own bizsnap, as its README says (npx bizsnap pack); --no: never one from the registry.
run(app, "npx", "--no", "bizsnap", "pack");
rmSync(work, { recursive: true, force: true });
console.log(`consumer.mjs: an app made from the ${version} tarballs builds, passes its tests and packs`);
