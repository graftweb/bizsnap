import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_ID_PATTERN, ROUTE_PATH_PATTERN } from "@bizsnap/manifest";

/** What a new app's directory leaves out of a template: what its build and its tools write. */
const SKIPPED = /(^|\/)(node_modules|\.rootstock|\.wrangler)(\/|$)|^(dist|apps|backends)\/|\.(bizsnap|graft|rootstock|tsbuildinfo)$|(^|\/)\.dev\.vars$/;

const GITIGNORE = ["node_modules/", "dist/", "apps/", "backends/", ".rootstock/", ".dev.vars", "*.bizsnap", "*.tsbuildinfo", ""].join("\n");

/** Where the templates are: next to dist/ in the published package, or the repository's templates/. */
export function templatesDir(): string {
  for (const rel of ["../templates/", "../../../templates/"]) {
    const dir = fileURLToPath(new URL(rel, import.meta.url));
    if (existsSync(dir)) return dir;
  }
  throw new Error("the templates are not there: reinstall @bizsnap/cli");
}

export async function listTemplates(dir = templatesDir()): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  return entries.filter((e) => e.isDirectory() && existsSync(join(dir, e.name, "bizsnap.json"))).map((e) => e.name).sort();
}

export interface NewAppOptions {
  /** The template's directory name, such as "app-routed". */
  template: string;
  /** The directory to create; it must not exist or be empty. */
  dir: string;
  /** The package id; app ids become "<id>.<suffix of the template's app id>". Default: from the directory name. */
  id?: string;
  /** The display name, in every language of the template. Default: the directory name. */
  name?: string;
  /** The Shell path of a template with routes. Default: "/" and the last part of the id. */
  route?: string;
  /** Version range for the @bizsnap/* dependencies. Default: this CLI's version, when it is a published one. */
  bizsnapVersion?: string;
  templates?: string;
}

export interface NewAppResult {
  dir: string;
  id: string;
  apps: string[];
  route?: string;
  files: number;
}

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (e.isFile()) out.push(p);
  }
  return out;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A package id from a directory name: "Acme Orders" → "acme.orders". */
export function idFromName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, ".")
    .replace(/\.{2,}/g, ".")
    .replace(/^\.|\.$/g, "");
}

/**
 * The BizSnap repository this CLI runs from, when it runs from one (not from an installed package), and whether a
 * directory is one of the repository's workspaces: only there do the repository's own @bizsnap/* packages resolve.
 */
export async function repositoryOf(dir: string): Promise<{ root: string; workspace: boolean } | undefined> {
  const root = fileURLToPath(new URL("../../..", import.meta.url)).replace(/[\\/]$/, "");
  if (!existsSync(join(root, "package.json"))) return undefined;
  const { name, workspaces } = JSON.parse(await readFile(join(root, "package.json"), "utf8")) as { name?: unknown; workspaces?: unknown };
  if (name !== "bizsnap-monorepo" || !Array.isArray(workspaces)) return undefined;
  const rel = relative(root, resolve(dir)).split(sep).join("/");
  const parent = rel.split("/").slice(0, -1).join("/");
  return { root, workspace: !rel.startsWith("..") && workspaces.some((w) => typeof w === "string" && w.endsWith("/*") && w.slice(0, -2) === parent) };
}

async function cliVersion(): Promise<string> {
  const pkg = JSON.parse(await readFile(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8")) as { version: string };
  return pkg.version;
}

/**
 * Creates an app from a template: copies it without build output, and renames the template's package id (and with
 * it every app id), its Shell path, its npm name and its display name.
 */
export async function newApp(o: NewAppOptions): Promise<NewAppResult> {
  const templates = o.templates ?? templatesDir();
  const available = await listTemplates(templates);
  if (!available.includes(o.template)) throw new Error(`unknown template "${o.template}": one of ${available.join(", ")}`);
  const src = join(templates, o.template);
  const dir = resolve(o.dir);
  if (existsSync(dir) && (await readdir(dir)).length > 0) throw new Error(dir + " is not empty");
  const dirName = basename(dir);
  const id = o.id ?? idFromName(dirName);
  const name = o.name ?? dirName;

  const manifest = JSON.parse(await readFile(join(src, "bizsnap.json"), "utf8")) as { id: string; apps: { id: string }[]; routes?: { path: string }[] };
  const apps = manifest.apps.map((a) => id + a.id.slice(manifest.id.length));
  for (const a of apps) if (!APP_ID_PATTERN.test(a)) throw new Error(`"${id}" does not make a valid app id ("${a}"): use lowercase letters, digits, "." and "-"`);
  const oldRoute = manifest.routes?.[0]?.path;
  const route = oldRoute && (o.route ?? "/" + (id.split(".").pop() ?? id).replace(/[^a-z0-9-]/g, "-").replace(/^-+|-+$/g, ""));
  if (route && !ROUTE_PATH_PATTERN.test(route)) throw new Error(`"${route}" is not a Shell path: "/" and lowercase letters, digits and "-", up to 4 segments`);
  const version = o.bizsnapVersion ?? ((v) => (v === "0.0.0" ? undefined : "^" + v))(await cliVersion());

  // The template's ids ("example.orders" covers "example.orders.web" too), then its Shell path where it stands
  // alone ("/orders", "/orders/new", "/__graft/dev/orders/…", not "routes/orders.tsx").
  const idPattern = new RegExp(escape(manifest.id) + "(?![a-z0-9])", "g");
  const routePattern = oldRoute && new RegExp("(?:(?<![\\w.-])|(?<=/__graft/dev))" + escape(oldRoute) + "(?![\\w-])", "g");
  const rename = (text: string) => {
    const t = text.replace(idPattern, id);
    return routePattern && route ? t.replace(routePattern, route) : t;
  };

  let files = 0;
  for (const file of await walk(src)) {
    const rel = relative(src, file).split(sep).join("/");
    if (SKIPPED.test(rel)) continue;
    const bytes = await readFile(file);
    let out: string | Uint8Array = bytes;
    if (!/\.(png|jpe?g|webp|gif|ico|woff2?)$/.test(rel)) {
      let text = rename(bytes.toString("utf8"));
      if (rel === "package.json") text = packageJson(text, dirName, version);
      if (rel === "bizsnap.json") text = displayName(text, name);
      if (rel === "public/graft.json") text = JSON.stringify({ ...JSON.parse(text), name }, null, 2) + "\n";
      out = text;
    }
    await mkdir(join(dir, ...rel.split("/").slice(0, -1)), { recursive: true });
    await writeFile(join(dir, ...rel.split("/")), out);
    files++;
  }
  await writeFile(join(dir, ".gitignore"), GITIGNORE);
  return { dir, id, apps, ...(route ? { route } : {}), files };
}

function packageJson(text: string, npmName: string, version: string | undefined): string {
  const p = JSON.parse(text) as Record<string, any>;
  p.name = npmName.toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
  delete p.description;
  if (version) {
    for (const deps of [p.dependencies, p.devDependencies]) for (const k of Object.keys(deps ?? {})) if (k.startsWith("@bizsnap/")) deps[k] = version;
  }
  return JSON.stringify(p, null, 2) + "\n";
}

function displayName(text: string, name: string): string {
  const m = JSON.parse(text) as Record<string, any>;
  m.name = typeof m.name === "object" && m.name ? Object.fromEntries(Object.keys(m.name).map((l) => [l, name])) : name;
  delete m.description;
  return JSON.stringify(m, null, 2) + "\n";
}
