/** App ids, as Graft and Rootstock accept them (no "--": drafts are "<id>--draft-<n>"). */
export const APP_ID_PATTERN = /^(?!.*--)[a-z0-9][a-z0-9.-]{1,126}[a-z0-9]$/;
/** Widget, shortcut and role ids. */
export const LOCAL_ID_PATTERN = /^[a-z0-9](?:[a-z0-9.-]{0,62}[a-z0-9])?$/;
/** A Shell path a package may bind: "/seg" or "/seg/seg", lowercase. */
export const ROUTE_PATH_PATTERN = /^(?:\/[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?){1,4}$/;
/** A Rootstock scope name. */
export const SCOPE_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/i;
export const SEMVER_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
export const DIGEST_PATTERN = /^sha256-[0-9a-f]{64}$/;

/**
 * First path segments the Shell keeps for itself. A package cannot bind them.
 */
export const RESERVED_ROUTE_SEGMENTS: readonly string[] = ["apps", "settings", "admin", "api", "auth", "login", "logout", "dashboard", "assets", "static", "_", "__graft"];

export type ParsedPermission =
  | { kind: "app"; appId: string; scope: string | "*" }
  | { kind: "host"; scope: string | "*" };

/** Parses "app:<appId>:<scope>", "app:<appId>:*", "host:<scope>" or "host:*". */
export function parsePermission(name: string): ParsedPermission | undefined {
  if (name.startsWith("host:")) {
    const scope = name.slice(5);
    return scope === "*" || SCOPE_PATTERN.test(scope) ? { kind: "host", scope } : undefined;
  }
  if (!name.startsWith("app:")) return undefined;
  const rest = name.slice(4);
  const i = rest.lastIndexOf(":");
  if (i < 0) return undefined;
  const appId = rest.slice(0, i);
  const scope = rest.slice(i + 1);
  if (!APP_ID_PATTERN.test(appId)) return undefined;
  return scope === "*" || SCOPE_PATTERN.test(scope) ? { kind: "app", appId, scope } : undefined;
}

/** Whether a semver range is one this package understands: "*", "x.y.z", or "^", "~", ">=" followed by a version. */
export function isSemverRange(range: string): boolean {
  if (range === "*") return true;
  return range.split("||").every((part) =>
    part.trim().split(/\s+/).every((c) => /^(\^|~|>=|<=|>|<|=)?(0|[1-9]\d*)(\.(0|[1-9]\d*|x|\*)){0,2}(-[0-9A-Za-z.-]+)?$/.test(c)),
  );
}

/** A package path: relative, "/" separated, no empty, "." or ".." segments. */
export function isPackagePath(path: string): boolean {
  if (!path || path.length > 512 || path.startsWith("/") || path.includes("\\")) return false;
  if (/[\u0000-\u001f\u007f]/.test(path)) return false;
  return path.split("/").every((s) => s !== "" && s !== "." && s !== "..");
}
