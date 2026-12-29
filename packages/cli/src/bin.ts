#!/usr/bin/env node
import { check, formatIssues, packDir } from "./index.js";

const HELP = `Usage: bizsnap <command> [options]

Commands:
  check [path]            Check a package directory or a .bizsnap file (default: .)
  pack [dir] [-o file]    Check a package directory and write <id>-<version>.bizsnap

A package directory has bizsnap.json, the built front ends and backends at the paths it names, and assets/.`;

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") {
    console.log(HELP);
    return cmd ? 0 : 1;
  }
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

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  },
);
