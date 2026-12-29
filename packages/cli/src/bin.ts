#!/usr/bin/env node
import { check, formatIssues, packDir } from "./index.js";
import { basename, join, relative } from "node:path";
import { listTemplates, newApp, repositoryOf } from "./new.js";

const HELP = `Usage: bizsnap <command> [options]

Commands:
  new <template> <dir>    Create an app from a template (bizsnap new: lists them)
      --id <package id>     Default: from the directory name; app ids are "<id>.web" …
      --name <name>         Display name; default: the directory name
      --route <path>        Shell path, for templates with routes; default "/" and the id's last part
  check [path]            Check a package directory or a .bizsnap file (default: .)
  pack [dir] [-o file]    Check a package directory and write <id>-<version>.bizsnap

A package directory has bizsnap.json, the built front ends and backends at the paths it names, and assets/.`;

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") {
    console.log(HELP);
    return cmd ? 0 : 1;
  }
  if (cmd === "new") return create(rest);
  const outAt = rest.indexOf("-o");
  const out = outAt >= 0 ? rest[outAt + 1] : undefined;
  const args = outAt >= 0 ? rest.filter((_, i) => i !== outAt && i !== outAt + 1) : rest;
  const target = args[0] ?? ".";
  if (cmd === "check") {
    const r = await check(target);
    if (r.issues.length) console.error(formatIssues(r.issues));
    if (r.ok) console.log(`ok: ${r.manifest.id}@${r.manifest.version}, ${r.apps.length} app(s)`);
    return r.ok ? 0 : 1;
  }
  if (cmd === "pack") {
    const { result, file, bytes } = await packDir(target, out);
    if (result.issues.length) console.error(formatIssues(result.issues));
    if (!file) return 1;
    console.log(`wrote ${file} (${bytes} bytes)`);
    return 0;
  }
  console.error(`unknown command: ${cmd}\n\n${HELP}`);
  return 1;
}

async function create(argv: string[]): Promise<number> {
  const flags: Record<string, string> = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--id" || a === "--name" || a === "--route") {
      const v = argv[++i];
      if (v === undefined) throw new Error(a + " needs a value");
      flags[a.slice(2)] = v;
    } else positional.push(a);
  }
  const [template, dir] = positional;
  if (!template || !dir) {
    console.log("Templates: " + (await listTemplates()).join(", ") + "\n\nbizsnap new <template> <dir> [--id <package id>] [--name <name>] [--route <path>]");
    return template ? 1 : 0;
  }
  const r = await newApp({ template, dir, ...flags });
  console.log(`created ${r.dir}: package ${r.id}, app${r.apps.length > 1 ? "s" : ""} ${r.apps.join(", ")}${r.route ? ", at " + r.route + " in the Shell" : ""}`);
  const repo = await repositoryOf(r.dir);
  if (!repo) console.log(`\n  cd ${dir}\n  npm install\n  npm run dev`);
  else if (repo.workspace) console.log(`\n  npm install    # in ${repo.root}: the app is one of the repository's workspaces\n  cd ${dir}\n  npm run dev`);
  else {
    const there = join(repo.root, "examples", basename(r.dir));
    const shown = relative(process.cwd(), there).startsWith("..") ? there : relative(process.cwd(), there);
    console.warn(
      `\nThis bizsnap runs from the repository (${repo.root}): it gives the app the repository's own @bizsnap/* packages, which resolve only in one of its workspaces.` +
        `\nFor an app of its own, remove ${dir} and create it with the published CLI:\n\n  npx @bizsnap/cli new ${template} ${dir}${flagText(flags)}\n` +
        `\nOr, to build it against the repository's packages, create it there:\n\n  npx bizsnap new ${template} ${shown}${flagText(flags)}\n  npm install    # in ${repo.root}`,
    );
  }
  return 0;
}

function flagText(flags: Record<string, string>): string {
  return Object.entries(flags)
    .map(([k, v]) => ` --${k} ${/\s/.test(v) ? JSON.stringify(v) : v}`)
    .join("");
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  },
);
