#!/usr/bin/env node
// Builds the workspaces in dependency order (npm run build --workspaces runs them alphabetically).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const read = (dir) => JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));

const pkgs = new Map();
for (const pattern of read(root).workspaces) {
  const base = join(root, pattern.replace(/\/\*$/, ""));
  if (!existsSync(base)) continue;
  for (const d of readdirSync(base, { withFileTypes: true })) {
    const dir = join(base, d.name);
    if (d.isDirectory() && existsSync(join(dir, "package.json"))) pkgs.set(read(dir).name, dir);
  }
}

const order = [];
const state = new Map();
const visit = (name) => {
  if (state.get(name) === "done") return;
  if (state.get(name) === "visiting") throw new Error("dependency cycle at " + name);
  state.set(name, "visiting");
  const p = read(pkgs.get(name));
  for (const dep of Object.keys({ ...p.dependencies, ...p.devDependencies, ...p.peerDependencies })) if (pkgs.has(dep)) visit(dep);
  state.set(name, "done");
  order.push(name);
};
for (const name of [...pkgs.keys()].sort()) visit(name);

for (const name of order) {
  if (!read(pkgs.get(name)).scripts?.build) continue;
  console.log("\n> " + name);
  execFileSync("npm", ["run", "build", "-w", name], { cwd: root, stdio: "inherit" });
}
