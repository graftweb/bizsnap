/**
 * Permissions are named as Rootstock names them: "app:<appId>:<scope>", "app:<appId>:*", "host:<scope>".
 */

export const appPermission = (appId: string, scope: string) => `app:${appId}:${scope}`;
export const hostPermission = (scope: string) => `host:${scope}`;

/** The app id of the platform's own backend: notifications, business audit and preferences. */
export const PLATFORM_APP = "bizsnap.platform";

/**
 * The error code a backend answers with (HTTP 403) when a request needs permissions the user has not allowed the
 * calling app yet. The Shell's proxy sees it, asks the user, and retries once.
 */
export const PERMISSION_REQUIRED = "BIZSNAP_PERMISSION_REQUIRED";

export interface PermissionRequiredBody {
  error: { code: typeof PERMISSION_REQUIRED; message: string; permissions: string[] };
}

/** The body of a 403 answer that asks for permissions. */
export function permissionRequired(permissions: string[], message = "This needs permissions the user has not allowed yet"): PermissionRequiredBody {
  return { error: { code: PERMISSION_REQUIRED, message, permissions } };
}

/** The permissions a response body asks for, if it is a permissionRequired() body. */
export function requiredPermissions(body: unknown): string[] | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const e = (body as { error?: unknown }).error;
  if (typeof e !== "object" || e === null) return undefined;
  const { code, permissions } = e as { code?: unknown; permissions?: unknown };
  if (code !== PERMISSION_REQUIRED || !Array.isArray(permissions) || !permissions.every((p) => typeof p === "string")) return undefined;
  return permissions;
}

/**
 * The permissions a Rootstock refusal names (full names), when the user may be able to allow them: detail.reason
 * "consent", or "ceiling" (the Host puts what the user allowed into the ceiling of the user's token). Undefined for
 * anything else: a missing grant is for an administrator, and "principal" means the target offers no such scope to
 * this kind of caller.
 */
export function deniedPermissions(body: unknown): string[] | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const e = (body as { error?: unknown }).error;
  if (typeof e !== "object" || e === null) return undefined;
  const { code, detail } = e as { code?: unknown; detail?: { permissions?: unknown; reason?: unknown } };
  if (code !== "E_CONSENT_REQUIRED" && code !== "E_FORBIDDEN") return undefined;
  if (detail?.reason !== "consent" && detail?.reason !== "ceiling") return undefined;
  const p = detail.permissions;
  return Array.isArray(p) && p.length > 0 && p.every((x) => typeof x === "string") ? p : undefined;
}

/** Whether a granted permission (possibly a wildcard) covers a wanted one. */
export function covers(granted: string, wanted: string): boolean {
  if (granted === "*" || granted === wanted) return true;
  if (granted === "host:*") return wanted.startsWith("host:");
  if (granted.startsWith("app:") && granted.endsWith(":*")) return wanted.startsWith(granted.slice(0, -1)) && wanted.indexOf(":", granted.length - 1) < 0;
  return false;
}
