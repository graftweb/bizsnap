import {
  APP_ID_PATTERN, DIGEST_PATTERN, LOCAL_ID_PATTERN, RESERVED_ROUTE_SEGMENTS, ROUTE_PATH_PATTERN, SEMVER_PATTERN,
  isPackagePath, isSemverRange, parsePermission,
} from "./names.js";
import type { BizSnapManifest, GridSize, ManifestIssue } from "./types.js";

export type ValidateResult =
  | { ok: true; manifest: BizSnapManifest; issues: ManifestIssue[] }
  | { ok: false; issues: ManifestIssue[] };

export interface ValidateOptions {
  /** The package's paths: when given, paths the manifest names must exist. */
  files?: Iterable<string>;
}

const KNOWN = new Set(["$schema", "bizsnap", "id", "version", "name", "description", "icon", "requires", "apps", "routes", "widgets", "shortcuts", "delegated", "scopes", "exports", "roles"]);
const GRID_COLUMNS = 12;
const GRID_MAX_ROWS = 12;

/** Apps of the platform itself, which every package may use without naming a dependency. */
const isPlatformApp = (appId: string) => appId === "bizsnap.platform" || appId.startsWith("bizsnap.platform.");

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Checks a parsed bizsnap.json on its own. Cross-checks with the apps' own manifests are in checkPackage. */
export function validateManifest(input: unknown, opts: ValidateOptions = {}): ValidateResult {
  const issues: ManifestIssue[] = [];
  const err = (path: string, code: string, message: string, hint?: string) =>
    issues.push({ severity: "error", path, code, message, ...(hint ? { hint } : {}) });
  const warn = (path: string, code: string, message: string, hint?: string) =>
    issues.push({ severity: "warning", path, code, message, ...(hint ? { hint } : {}) });
  const files = opts.files ? new Set(opts.files) : undefined;

  if (!isObj(input)) {
    err("", "type", "bizsnap.json must be a JSON object");
    return { ok: false, issues };
  }
  const m = input;
  for (const key of Object.keys(m)) if (!KNOWN.has(key)) warn(key, "unknown-field", `unknown field "${key}"`);

  const str = (path: string, v: unknown, required = false): v is string => {
    if (v === undefined) {
      if (required) err(path, "required", `${path} is required`);
      return false;
    }
    if (typeof v !== "string" || v === "") {
      err(path, "type", `${path} must be a non-empty string`);
      return false;
    }
    return true;
  };
  const localized = (path: string, v: unknown, required = false) => {
    if (v === undefined) {
      if (required) err(path, "required", `${path} is required`);
      return;
    }
    if (typeof v === "string") {
      if (v === "") err(path, "type", `${path} must not be empty`);
      return;
    }
    if (!isObj(v) || Object.keys(v).length === 0 || !Object.values(v).every((x) => typeof x === "string" && x !== "")) {
      err(path, "type", `${path} must be a string or an object of language tags to strings`, 'For example { "zh-CN": "客户", "en": "Customers" }.');
    }
  };
  const file = (path: string, v: unknown) => {
    if (!str(path, v)) return;
    if (!isPackagePath(v)) err(path, "path", `${path} is not a valid package path`, "Use a relative path such as assets/icon.svg.");
    else if (files && !files.has(v)) err(path, "missing-file", `${v} is not in the package`);
  };
  const permissions = (path: string, v: unknown) => {
    if (v === undefined) return;
    if (!Array.isArray(v)) return err(path, "type", `${path} must be an array of permissions`);
    v.forEach((p, i) => {
      if (typeof p !== "string" || !parsePermission(p)) err(`${path}[${i}]`, "permission", `${JSON.stringify(p)} is not a permission`, 'Use "app:<appId>:<scope>", "app:<appId>:*" or "host:<scope>".');
    });
  };
  const array = (path: string, v: unknown): unknown[] => {
    if (v === undefined) return [];
    if (!Array.isArray(v)) {
      err(path, "type", `${path} must be an array`);
      return [];
    }
    return v;
  };
  const unique = (path: string, seen: Set<string>, id: string, what: string) => {
    if (seen.has(id)) err(path, "duplicate", `${what} "${id}" is declared twice`);
    seen.add(id);
  };

  // Identity
  if (m.bizsnap !== 1) err("bizsnap", "format", "bizsnap must be 1");
  const pkgId = typeof m.id === "string" ? m.id : undefined;
  if (str("id", m.id, true) && !APP_ID_PATTERN.test(m.id)) err("id", "id", `"${m.id}" is not a valid package id`, "Use lowercase letters, digits, \".\" and \"-\", 3–128 characters, such as acme.crm; no \"--\".");
  if (str("version", m.version, true) && !SEMVER_PATTERN.test(m.version)) err("version", "version", `"${m.version}" is not a semantic version`);
  localized("name", m.name, true);
  localized("description", m.description);
  if (m.icon !== undefined) file("icon", m.icon);

  // Requirements
  const requiredPackages = new Set<string>();
  if (m.requires !== undefined) {
    if (!isObj(m.requires)) err("requires", "type", "requires must be an object");
    else {
      for (const k of ["bizsnap", "designTokens"] as const) {
        const v = m.requires[k];
        if (v !== undefined && (typeof v !== "string" || !isSemverRange(v))) err(`requires.${k}`, "range", `requires.${k} must be a semver range`);
      }
      const deps = m.requires.packages;
      if (deps !== undefined) {
        if (!isObj(deps)) err("requires.packages", "type", "requires.packages must be an object of package ids to semver ranges");
        else for (const [id, range] of Object.entries(deps)) {
          if (!APP_ID_PATTERN.test(id)) err(`requires.packages.${id}`, "id", `"${id}" is not a valid package id`);
          if (typeof range !== "string" || !isSemverRange(range)) err(`requires.packages.${id}`, "range", "must be a semver range");
          if (id === pkgId) err(`requires.packages.${id}`, "self", "a package cannot require itself");
          requiredPackages.add(id);
        }
      }
    }
  }

  // Apps
  const appIds = new Set<string>();
  const appsArr = array("apps", m.apps);
  if (m.apps === undefined) err("apps", "required", "apps is required");
  else if (appsArr.length === 0) err("apps", "empty", "a package has at least one app");
  appsArr.forEach((a, i) => {
    const p = `apps[${i}]`;
    if (!isObj(a)) return err(p, "type", `${p} must be an object`);
    if (str(`${p}.id`, a.id, true)) {
      if (!APP_ID_PATTERN.test(a.id)) err(`${p}.id`, "id", `"${a.id}" is not a valid app id`);
      else if (pkgId && !a.id.startsWith(pkgId + ".")) err(`${p}.id`, "prefix", `app id "${a.id}" must start with "${pkgId}."`, "Every app of a package shares the package id as a prefix, so allow lists can name the package.");
      unique(`${p}.id`, appIds, a.id, "app");
    }
    if (a.graft === undefined && a.rootstock === undefined) err(p, "empty-app", `${p} has neither a graft front end nor a rootstock backend`);
    if (a.graft !== undefined) {
      file(`${p}.graft`, a.graft);
      if (typeof a.graft === "string" && !a.graft.endsWith(".graft")) warn(`${p}.graft`, "extension", "a front end package usually ends in .graft");
    }
    if (a.rootstock !== undefined) {
      file(`${p}.rootstock`, a.rootstock);
      if (typeof a.rootstock === "string" && !a.rootstock.endsWith(".rootstock")) warn(`${p}.rootstock`, "extension", "a backend package usually ends in .rootstock");
    }
    if (a.source !== undefined) {
      if (!isObj(a.source)) err(`${p}.source`, "type", "source must be an object");
      else {
        file(`${p}.source.path`, a.source.path);
        if (typeof a.source.digest !== "string" || !DIGEST_PATTERN.test(a.source.digest)) err(`${p}.source.digest`, "digest", 'source.digest must be "sha256-" and 64 lowercase hex digits');
        if (a.source.build !== undefined) str(`${p}.source.build`, a.source.build);
      }
    }
  });
  const frontEnds = new Set(appsArr.filter((a): a is Record<string, unknown> => isObj(a) && a.graft !== undefined && typeof a.id === "string").map((a) => a.id as string));
  const appRef = (path: string, v: unknown) => {
    if (!str(path, v, true)) return;
    if (!appIds.has(v)) err(path, "unknown-app", `"${v}" is not an app of this package`);
    else if (!frontEnds.has(v)) err(path, "no-front-end", `app "${v}" has no graft front end`);
  };

  // Routes
  const routePaths: string[] = [];
  array("routes", m.routes).forEach((r, i) => {
    const p = `routes[${i}]`;
    if (!isObj(r)) return err(p, "type", `${p} must be an object`);
    appRef(`${p}.app`, r.app);
    if (str(`${p}.path`, r.path, true)) {
      if (!ROUTE_PATH_PATTERN.test(r.path)) err(`${p}.path`, "route-path", `"${r.path}" is not a valid Shell path`, "Use one to four lowercase segments of letters, digits and \"-\", such as /crm or /finance/ledger.");
      else {
        const first = r.path.split("/")[1]!;
        if (RESERVED_ROUTE_SEGMENTS.includes(first)) err(`${p}.path`, "reserved", `"/${first}" is reserved by the Shell`);
        for (const other of routePaths) {
          if (other === r.path || other.startsWith(r.path + "/") || r.path.startsWith(other + "/")) err(`${p}.path`, "route-overlap", `"${r.path}" overlaps "${other}"`, "A page has one path binding: routes may not be nested.");
        }
        routePaths.push(r.path);
      }
    }
    if (r.scope !== undefined && (typeof r.scope !== "string" || !r.scope.startsWith("/"))) err(`${p}.scope`, "scope", "scope must be an app route prefix starting with /");
    if (r.title !== undefined && typeof r.title !== "boolean") err(`${p}.title`, "type", "title must be a boolean");
    if (r.hostParams !== undefined && (!Array.isArray(r.hostParams) || !r.hostParams.every((x) => typeof x === "string" && /^[A-Za-z0-9_.-]+\*?$/.test(x)))) {
      err(`${p}.hostParams`, "type", "hostParams must be an array of query parameter names (a trailing * matches a prefix)");
    }
  });

  // Widgets
  const widgetIds = new Set<string>();
  array("widgets", m.widgets).forEach((w, i) => {
    const p = `widgets[${i}]`;
    if (!isObj(w)) return err(p, "type", `${p} must be an object`);
    if (str(`${p}.id`, w.id, true)) {
      if (!LOCAL_ID_PATTERN.test(w.id)) err(`${p}.id`, "id", `"${w.id}" is not a valid widget id`);
      unique(`${p}.id`, widgetIds, w.id, "widget");
    }
    appRef(`${p}.app`, w.app);
    if (str(`${p}.route`, w.route, true) && !w.route.startsWith("/")) err(`${p}.route`, "route", "route must be an app route starting with /");
    localized(`${p}.title`, w.title, true);
    localized(`${p}.description`, w.description);
    if (w.size !== undefined) checkSize(`${p}.size`, w.size, err);
    if (w.config !== undefined) {
      if (!isObj(w.config)) err(`${p}.config`, "type", "config must be an object");
      else file(`${p}.config.schema`, w.config.schema);
    }
    permissions(`${p}.permissions`, w.permissions);
  });

  // Shortcuts
  const shortcutIds = new Set<string>();
  array("shortcuts", m.shortcuts).forEach((s, i) => {
    const p = `shortcuts[${i}]`;
    if (!isObj(s)) return err(p, "type", `${p} must be an object`);
    if (str(`${p}.id`, s.id, true)) {
      if (!LOCAL_ID_PATTERN.test(s.id)) err(`${p}.id`, "id", `"${s.id}" is not a valid shortcut id`);
      unique(`${p}.id`, shortcutIds, s.id, "shortcut");
    }
    localized(`${p}.title`, s.title, true);
    localized(`${p}.group`, s.group);
    if (s.icon !== undefined) file(`${p}.icon`, s.icon);
    if (str(`${p}.path`, s.path, true)) {
      const pathname = s.path.split(/[?#]/)[0]!;
      if (!routePaths.some((r) => pathname === r || pathname.startsWith(r + "/"))) {
        err(`${p}.path`, "outside-routes", `"${s.path}" is not below a route of this package`, "A shortcut opens a path of one of the package's routes, such as /crm/deals/new.");
      }
    }
    permissions(`${p}.permissions`, s.permissions);
  });

  // Delegated permissions
  if (m.delegated !== undefined) {
    if (!isObj(m.delegated)) err("delegated", "type", "delegated must be an object of permissions to { reason }");
    else for (const [perm, d] of Object.entries(m.delegated)) {
      const p = `delegated.${perm}`;
      const parsed = parsePermission(perm);
      if (!parsed) err(p, "permission", `"${perm}" is not a permission`, 'Use "app:<appId>:<scope>" or "host:<scope>".');
      else if (parsed.kind === "app" && appIds.has(parsed.appId)) warn(p, "own-app", `"${perm}" is a scope of this package`, "An app needs no delegation for its own backend; other apps of the package are covered by roles.");
      else if (parsed.kind === "app" && !appIds.has(parsed.appId) && !isPlatformApp(parsed.appId) && ![...requiredPackages].some((id) => parsed.appId.startsWith(id + "."))) {
        warn(p, "undeclared-dependency", `"${perm}" belongs to a package that requires.packages does not name`, "Add the package to requires.packages; it must export the scope.");
      }
      if (!isObj(d)) err(p, "type", `${p} must be an object with a reason`);
      else localized(`${p}.reason`, d.reason, true);
    }
  }

  // Descriptions of the package's scopes
  if (m.scopes !== undefined) {
    if (!isObj(m.scopes)) err("scopes", "type", "scopes must be an object of scopes to { description }");
    else for (const [perm, d] of Object.entries(m.scopes)) {
      const p = `scopes.${perm}`;
      const parsed = parsePermission(perm);
      if (!parsed || parsed.kind !== "app" || parsed.scope === "*") err(p, "permission", `"${perm}" must be "app:<appId>:<scope>"`);
      else if (!appIds.has(parsed.appId)) err(p, "foreign-scope", `"${perm}" is not a scope of an app of this package`);
      if (!isObj(d)) err(p, "type", `${p} must be an object with a description`);
      else localized(`${p}.description`, d.description, true);
    }
  }

  // Exports
  if (m.exports !== undefined) {
    if (!isObj(m.exports)) err("exports", "type", "exports must be an object");
    else array("exports.scopes", m.exports.scopes).forEach((s, i) => {
      const p = `exports.scopes[${i}]`;
      const parsed = typeof s === "string" ? parsePermission(s) : undefined;
      if (!parsed || parsed.kind !== "app" || parsed.scope === "*") err(p, "permission", `${JSON.stringify(s)} must be "app:<appId>:<scope>"`);
      else if (!appIds.has(parsed.appId)) err(p, "foreign-scope", `"${s}" is not a scope of an app of this package`);
    });
  }

  // Roles
  if (m.roles !== undefined) {
    if (!isObj(m.roles)) err("roles", "type", "roles must be an object of role ids to { permissions }");
    else for (const [id, role] of Object.entries(m.roles)) {
      const p = `roles.${id}`;
      if (!LOCAL_ID_PATTERN.test(id)) err(p, "id", `"${id}" is not a valid role id`);
      if (!isObj(role)) {
        err(p, "type", `${p} must be an object`);
        continue;
      }
      localized(`${p}.name`, role.name);
      if (role.permissions === undefined) err(`${p}.permissions`, "required", "permissions is required");
      permissions(`${p}.permissions`, role.permissions);
    }
  }

  if (issues.some((x) => x.severity === "error")) return { ok: false, issues };
  return { ok: true, manifest: m as unknown as BizSnapManifest, issues };
}

function checkSize(path: string, size: unknown, err: (path: string, code: string, message: string, hint?: string) => void) {
  if (!isObj(size)) return err(path, "type", "size must be an object of default, min and max");
  const cell = (k: string): GridSize | undefined => {
    const v = size[k];
    if (v === undefined) return undefined;
    if (!Array.isArray(v) || v.length !== 2 || !v.every((n) => Number.isInteger(n) && n >= 1)) {
      err(`${path}.${k}`, "size", `${path}.${k} must be [columns, rows] of positive integers`);
      return undefined;
    }
    const [c, r] = v as GridSize;
    if (c > GRID_COLUMNS || r > GRID_MAX_ROWS) err(`${path}.${k}`, "size", `${path}.${k} is larger than the grid (${GRID_COLUMNS} columns, ${GRID_MAX_ROWS} rows)`);
    return [c, r];
  };
  const min = cell("min");
  const def = cell("default");
  const max = cell("max");
  const le = (a?: GridSize, b?: GridSize) => !a || !b || (a[0] <= b[0] && a[1] <= b[1]);
  if (!le(min, def) || !le(def, max) || !le(min, max)) err(path, "size-order", "size must satisfy min ≤ default ≤ max in both columns and rows");
}

/** The localized string for a language: the exact tag, then its language, then English, then the first one. */
export function localize(value: string | Record<string, string> | undefined, lang: string): string | undefined {
  if (value === undefined || typeof value === "string") return value;
  const base = lang.split("-")[0]!;
  return value[lang] ?? Object.entries(value).find(([k]) => k.split("-")[0] === base)?.[1] ?? value.en ?? Object.values(value)[0];
}
