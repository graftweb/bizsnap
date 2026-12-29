import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { checkPackage as checkGraftPackage, type PackageLimits } from "@graftweb/pack";
import { validateManifest as validateRootstockManifest } from "@graftweb/rootstock-protocol";
import { parsePermission } from "./names.js";
import type { BizSnapManifest, ManifestIssue } from "./types.js";
import { validateManifest } from "./validate.js";

/** File name of the manifest at the root of a package. */
export const MANIFEST_FILE = "bizsnap.json";
/** File extension of a package. */
export const PACKAGE_EXTENSION = ".bizsnap";
/** Media type of a package. */
export const PACKAGE_MEDIA_TYPE = "application/vnd.bizsnap.package+zip";

export type PackageFiles = Map<string, Uint8Array>;

/** What the front end of an app asks for, as its graft.json says, and the package as Graft imports it. */
export interface FrontEndInfo {
  path: string;
  /** graft.json, as Graft's checks normalize it. */
  manifest: Record<string, unknown>;
  version: string;
  /** The content hash of the Graft package's index. */
  contentHash: string;
}

/** What the backend of an app offers and asks for, as its rootstock.json says. */
export interface BackEndInfo {
  path: string;
  manifest: Record<string, unknown>;
  /** Scope names of auth.scopes. */
  scopes: string[];
  /** auth.requests.delegate. */
  delegate: string[];
}

export interface CheckedApp {
  id: string;
  graft?: FrontEndInfo;
  rootstock?: BackEndInfo;
}

export type CheckResult =
  | { ok: true; manifest: BizSnapManifest; apps: CheckedApp[]; issues: ManifestIssue[] }
  | { ok: false; manifest?: BizSnapManifest; apps: CheckedApp[]; issues: ManifestIssue[] };

/** How much a ZIP may unpack to, so that a small archive cannot exhaust memory (a ZIP bomb). */
export interface UnpackLimits {
  maxEntries: number;
  /** The sum of the entries' sizes. */
  maxBytes: number;
}

export const UNPACK_LIMITS: UnpackLimits = { maxEntries: 5000, maxBytes: 64 * 1024 * 1024 };

/** The largest .bizsnap file the host accepts. */
export const MAX_PACKAGE_BYTES = 50 * 1024 * 1024;

/** The limits of Graft's checks for a front end: it may not unpack to more than the whole package may. */
export const GRAFT_LIMITS: Partial<PackageLimits> = { maxFiles: UNPACK_LIMITS.maxEntries, maxTotalSize: UNPACK_LIMITS.maxBytes, maxFileSize: UNPACK_LIMITS.maxBytes };

/** A ZIP over the limits, or with an entry name that is not a plain relative path. */
export class UnpackError extends Error {
  override name = "UnpackError";
}

/** A relative path without ".", "..", empty segments, backslashes or control characters. */
export function isSafePath(path: string): boolean {
  if (!path || path.length > 512 || path.startsWith("/") || /[\\\u0000-\u001f\u007f]/.test(path)) return false;
  const parts = (path.endsWith("/") ? path.slice(0, -1) : path).split("/");
  return parts.every((p) => p !== "" && p !== "." && p !== "..");
}

/**
 * Reads a ZIP's entries within limits; only those `want` accepts are decompressed. The sizes are those of the
 * central directory, which the decompression does not exceed.
 */
function unzipBounded(zip: Uint8Array, limits: UnpackLimits, want: (name: string, size: number) => boolean = () => true): { files: Record<string, Uint8Array>; names: string[] } {
  let entries = 0;
  let bytes = 0;
  const names: string[] = [];
  const files = unzipSync(zip, {
    filter: (f) => {
      if (++entries > limits.maxEntries) throw new UnpackError(`more than ${limits.maxEntries} entries`);
      if (!isSafePath(f.name)) throw new UnpackError(`not a plain relative path: ${JSON.stringify(f.name.slice(0, 100))}`);
      if (f.name.endsWith("/")) return false;
      bytes += f.originalSize;
      if (bytes > limits.maxBytes) throw new UnpackError(`unpacks to more than ${limits.maxBytes} bytes`);
      names.push(f.name);
      return want(f.name, f.originalSize);
    },
  });
  return { files, names };
}

/** Unpacks a .bizsnap (a ZIP) into its files, within limits (UnpackError otherwise). Directories are dropped. */
export function unpack(zip: Uint8Array, limits: UnpackLimits = UNPACK_LIMITS): PackageFiles {
  return new Map(Object.entries(unzipBounded(zip, limits).files));
}

/** Packs files into a .bizsnap. Packages are already compressed, so they are stored as they are. */
export function pack(files: PackageFiles | Record<string, Uint8Array>): Uint8Array {
  const entries = files instanceof Map ? Object.fromEntries(files) : files;
  const zippable: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
  for (const [path, data] of Object.entries(entries).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    zippable[path] = [data, { level: /\.(graft|rootstock|zip|png|jpe?g|webp|woff2?)$/.test(path) ? 0 : 6 }];
  }
  return zipSync(zippable, { mtime: new Date("1980-01-01T00:00:00Z") });
}

/** "sha256-<hex>" of some bytes. */
export async function sha256Digest(data: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data as Uint8Array<ArrayBuffer>));
  return "sha256-" + [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Checks a whole package: bizsnap.json, its front ends with Graft's own package checks (paths, file hashes,
 * limits, graft.json), and against bizsnap.json the graft.json and rootstock.json of every app it contains. The
 * host runs the same checks when a package is uploaded and installed.
 */
export async function checkPackage(input: PackageFiles | Uint8Array): Promise<CheckResult> {
  const issues: ManifestIssue[] = [];
  if (input instanceof Uint8Array && input.byteLength > MAX_PACKAGE_BYTES) {
    issues.push({ severity: "error", path: "", code: "too-large", message: `the package is larger than ${MAX_PACKAGE_BYTES / 1024 / 1024} MB, the most the host accepts` });
    return { ok: false, apps: [], issues };
  }
  const files = input instanceof Uint8Array ? unpack(input) : input;
  const err = (path: string, code: string, message: string, hint?: string) =>
    issues.push({ severity: "error", path, code, message, ...(hint ? { hint } : {}) });
  const warn = (path: string, code: string, message: string, hint?: string) =>
    issues.push({ severity: "warning", path, code, message, ...(hint ? { hint } : {}) });

  const raw = files.get(MANIFEST_FILE);
  if (!raw) {
    err(MANIFEST_FILE, "missing-file", "the package has no bizsnap.json at its root");
    return { ok: false, apps: [], issues };
  }
  let json: unknown;
  try {
    json = JSON.parse(strFromU8(raw));
  } catch (e) {
    err(MANIFEST_FILE, "json", "bizsnap.json is not valid JSON: " + (e as Error).message);
    return { ok: false, apps: [], issues };
  }
  const own = validateManifest(json, { files: files.keys() });
  issues.push(...own.issues);
  if (!own.ok) return { ok: false, apps: [], issues };
  const manifest = own.manifest;

  const bound = new Set<string>([...(manifest.routes ?? []).map((r) => r.app), ...(manifest.widgets ?? []).map((w) => w.app)]);
  const apps: CheckedApp[] = [];
  for (const [i, app] of manifest.apps.entries()) {
    const checked: CheckedApp = { id: app.id };
    apps.push(checked);
    if (app.graft) {
      const g = await checkGraftPackage(files.get(app.graft)!, { limits: GRAFT_LIMITS });
      for (const x of g.issues) issues.push({ ...x, path: x.path ? `${app.graft}:${x.path}` : app.graft });
      if (g.ok) {
        const inner = g.index.manifest as unknown as Record<string, unknown>;
        if (inner.id !== app.id) err(`apps[${i}].graft`, "id-mismatch", `${app.graft} has id "${String(inner.id)}", not "${app.id}"`);
        const routing = inner.routing;
        if (bound.has(app.id) && !(isObj(routing) && routing.bindable === true)) {
          err(`apps[${i}].graft`, "not-bindable", `app "${app.id}" is used by a route or a widget, but its graft.json does not say routing.bindable`, 'Add "routing": { "bindable": true } to its graft.json.');
        }
        checked.graft = { path: app.graft, manifest: inner, version: g.index.version, contentHash: g.index.contentHash };
      }
    }
    if (app.rootstock) {
      const inner = innerManifest(files.get(app.rootstock)!, "rootstock.json", app.rootstock, err);
      if (inner) {
        const r = validateRootstockManifest(inner.manifest);
        for (const x of r.issues) issues.push({ severity: x.severity, path: `${app.rootstock}:${x.path}`, code: "rootstock", message: x.message });
        if (inner.manifest.id !== app.id) err(`apps[${i}].rootstock`, "id-mismatch", `${app.rootstock} has id "${String(inner.manifest.id)}", not "${app.id}"`);
        const auth = isObj(inner.manifest.auth) ? inner.manifest.auth : {};
        const scopes = isObj(auth.scopes) ? Object.keys(auth.scopes) : [];
        const requests = isObj(auth.requests) ? auth.requests : {};
        const delegate = Array.isArray(requests.delegate) ? requests.delegate.filter((x): x is string => typeof x === "string") : [];
        checked.rootstock = { path: app.rootstock, manifest: inner.manifest, scopes, delegate };
      }
    }
    if (app.source) {
      const data = files.get(app.source.path);
      if (data && (await sha256Digest(data)) !== app.source.digest) err(`apps[${i}].source.digest`, "digest-mismatch", `the digest of ${app.source.path} is not ${app.source.digest}`);
    }
  }

  // Delegated permissions against what the backends ask Rootstock for.
  const ownIds = new Set(manifest.apps.map((a) => a.id));
  const requested = new Set(apps.flatMap((a) => a.rootstock?.delegate ?? []));
  for (const perm of Object.keys(manifest.delegated ?? {})) {
    if (!requested.has(perm)) warn(`delegated.${perm}`, "not-requested", `no backend of the package asks for "${perm}" in auth.requests.delegate`, "A grant can only give what a backend asks for; add it to the backend's rootstock.json or remove it here.");
  }
  for (const perm of requested) {
    const parsed = parsePermission(perm.split("#")[0]!);
    const foreign = parsed && !(parsed.kind === "app" && ownIds.has(parsed.appId));
    if (foreign && !(perm in (manifest.delegated ?? {}))) warn("delegated", "no-reason", `"${perm}" is asked for by a backend but has no reason in delegated`, "People are shown the reason when they are asked to allow it.");
  }

  // Exports and roles against the scopes the backends declare.
  const scopesOf = new Map(apps.map((a) => [a.id, new Set(a.rootstock?.scopes ?? [])]));
  for (const s of Object.keys(manifest.scopes ?? {})) {
    const parsed = parsePermission(s);
    if (parsed?.kind === "app" && scopesOf.has(parsed.appId) && !scopesOf.get(parsed.appId)!.has(parsed.scope)) warn(`scopes.${s}`, "unknown-scope", `"${s}" is not declared in the auth.scopes of ${parsed.appId}`);
  }
  (manifest.exports?.scopes ?? []).forEach((s, i) => {
    const parsed = parsePermission(s);
    if (parsed?.kind === "app" && !scopesOf.get(parsed.appId)?.has(parsed.scope)) err(`exports.scopes[${i}]`, "unknown-scope", `"${s}" is not declared in the auth.scopes of ${parsed.appId}`);
  });
  for (const [id, role] of Object.entries(manifest.roles ?? {})) {
    role.permissions.forEach((s, i) => {
      const parsed = parsePermission(s);
      if (parsed?.kind === "app" && ownIds.has(parsed.appId) && parsed.scope !== "*" && !scopesOf.get(parsed.appId)?.has(parsed.scope)) {
        warn(`roles.${id}.permissions[${i}]`, "unknown-scope", `"${s}" is not declared in the auth.scopes of ${parsed.appId}`);
      }
    });
  }

  const ok = !issues.some((x) => x.severity === "error");
  return ok ? { ok, manifest, apps, issues } : { ok, manifest, apps, issues };
}

/** Manifests of front ends and backends are small; only the manifest is decompressed. */
const MAX_INNER_MANIFEST = 1024 * 1024;

function innerManifest(zip: Uint8Array, name: string, path: string, err: (path: string, code: string, message: string) => void): { manifest: Record<string, unknown> } | undefined {
  let entries: Record<string, Uint8Array>;
  let names: string[];
  try {
    ({ files: entries, names } = unzipBounded(zip, UNPACK_LIMITS, (n, size) => n === name && size <= MAX_INNER_MANIFEST));
  } catch (e) {
    err(path, "zip", e instanceof UnpackError ? `${path}: ${e.message}` : `${path} is not a ZIP file`);
    return undefined;
  }
  const raw = entries[name];
  if (!raw && names.includes(name)) {
    err(path, "too-large", `${name} in ${path} is larger than ${MAX_INNER_MANIFEST} bytes`);
    return undefined;
  }
  if (!raw) {
    err(path, "missing-file", `${path} has no ${name} at its root`);
    return undefined;
  }
  try {
    const manifest = JSON.parse(strFromU8(raw));
    if (!isObj(manifest)) throw new Error("not an object");
    return { manifest };
  } catch (e) {
    err(path, "json", `${name} in ${path} is not a JSON object: ${(e as Error).message}`);
    return undefined;
  }
}

/** The manifest as file content. */
export function manifestFile(manifest: BizSnapManifest): Uint8Array {
  return strToU8(JSON.stringify(manifest, null, 2) + "\n");
}
