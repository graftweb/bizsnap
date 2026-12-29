#!/usr/bin/env node
// Sets one version on every published package (lockstep: the tag vX.Y.Z releases X.Y.Z), and sets every
// workspace's dependencies on them (dependencies, devDependencies, peerDependencies) to ^X.Y.Z, so that an app's
// @bizsnap/* packages resolve to one copy of each and the workspaces still link each other. The repository stays at
// 0.0.0: this runs on a release's checkout and is not committed. Usage: node scripts/release/version.mjs 0.1.0
import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PACKAGES } from "./packages.mjs";

const version = process.argv[2]?.replace(/^v/, "");
if (!version || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error("usage: version.mjs <semver>, e.g. 0.1.0 or 0.1.0-rc.1");
  process.exit(2);
}
const root = fileURLToPath(new URL("../..", import.meta.url));
const published = new Set(PACKAGES.map((p) => p.name));
const { workspaces } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const dirs = workspaces.flatMap((w) => {
  const parent = join(root, w.replace(/\/\*$/, ""));
  return existsSync(parent) ? readdirSync(parent, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(parent, e.name)) : [];
});
for (const dir of dirs) {
  const file = join(dir, "package.json");
  if (!existsSync(file)) continue;
  const pkg = JSON.parse(readFileSync(file, "utf8"));
  let changed = false;
  if (published.has(pkg.name)) {
    pkg.version = version;
    changed = true;
  }
  for (const field of ["dependencies", "devDependencies", "peerDependencies"]) {
    for (const dep of Object.keys(pkg[field] ?? {})) {
      if (published.has(dep)) {
        pkg[field][dep] = "^" + version;
        changed = true;
      }
    }
  }
  if (!changed) continue;
  writeFileSync(file, JSON.stringify(pkg, null, 2) + "\n");
  console.log(published.has(pkg.name) ? `${pkg.name}@${version}` : `${pkg.name}: @bizsnap/* ^${version}`);
}
