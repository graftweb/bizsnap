import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { checkPackage, pack, type BizSnapManifest, type CheckResult, type ManifestIssue, type PackageFiles } from "@bizsnap/manifest";

export * from "./new.js";

/** Directories of a package source whose files are all included. */
const INCLUDED_DIRS = ["assets"];

/**
 * The files of a package from a directory: bizsnap.json, every file it names, and everything under assets/.
 * Front ends and backends must have been built into the paths bizsnap.json names.
 */
export async function collectFiles(dir: string): Promise<PackageFiles> {
  const files: PackageFiles = new Map();
  const manifestBytes = await readFile(join(dir, "bizsnap.json"));
  files.set("bizsnap.json", manifestBytes);
  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as Partial<BizSnapManifest>;
  const named = new Set<string>();
  const add = (p: unknown) => {
    if (typeof p === "string" && p) named.add(p);
  };
  add(manifest.icon);
  for (const a of manifest.apps ?? []) {
    add(a.graft);
    add(a.rootstock);
    add(a.source?.path);
  }
  for (const w of manifest.widgets ?? []) add(w.config?.schema);
  for (const s of manifest.shortcuts ?? []) add(s.icon);
  for (const p of named) {
    try {
      files.set(p, await readFile(join(dir, ...p.split("/"))));
    } catch {
      // Left out: checkPackage reports it as missing.
    }
  }
  for (const d of INCLUDED_DIRS) for (const p of await walk(join(dir, d))) files.set(relative(dir, p).split(sep).join("/"), await readFile(p));
  return files;
}

async function walk(dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (e.isFile()) out.push(p);
  }
  return out;
}

/** Checks a .bizsnap file or a package directory. */
export async function check(path: string): Promise<CheckResult> {
  const s = await stat(path);
  return checkPackage(s.isDirectory() ? await collectFiles(path) : new Uint8Array(await readFile(path)));
}

/** Checks a package directory and writes the .bizsnap. Writes nothing when the check fails. */
export async function packDir(dir: string, out?: string): Promise<{ result: CheckResult; file?: string; bytes?: number }> {
  const files = await collectFiles(dir);
  const result = await checkPackage(files);
  if (!result.ok) return { result };
  const file = out ?? join(dir, `${result.manifest.id}-${result.manifest.version}.bizsnap`);
  const zip = pack(files);
  await writeFile(file, zip);
  return { result, file, bytes: zip.byteLength };
}

export function formatIssues(issues: ManifestIssue[]): string {
  return issues
    .map((i) => `${i.severity === "error" ? "error" : "warning"} ${i.path || "(package)"}: ${i.message} [${i.code}]${i.hint ? "\n  hint: " + i.hint : ""}`)
    .join("\n");
}
