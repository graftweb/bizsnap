import { permissionRequired, requiredPermissions, PERMISSION_REQUIRED } from "@bizsnap/sdk";

export { PERMISSION_REQUIRED, permissionRequired, requiredPermissions };

/**
 * A request needs permissions the user has not allowed the calling app yet. Its response (403
 * BIZSNAP_PERMISSION_REQUIRED, with full permission names) goes back to the app's front end unchanged: the Shell
 * asks the user and retries once.
 */
export class PermissionRequiredError extends Error {
  override readonly name = "PermissionRequiredError";
  constructor(
    readonly permissions: string[],
    message = "This needs permissions the user has not allowed yet",
  ) {
    super(message);
  }

  toResponse(): Response {
    return Response.json(permissionRequired(this.permissions, this.message), { status: 403 });
  }
}

/** The 403 that asks the user for delegated permissions (full names, such as "app:bizsnap.platform:notify.send"). */
export function needDelegation(permissions: string[], message?: string): Response {
  return new PermissionRequiredError(permissions, message).toResponse();
}

/**
 * Another app's answer, as the front end should see it. A BizSnap permission request passes as it is. Rootstock's
 * E_FORBIDDEN from the other app (its requireScope, with detail.missing in its own scope names) becomes a permission
 * request with full names, so that the Shell can ask the user. When the user allowed none of the other app's scopes
 * yet, the gateway itself refuses, without saying which are missing: `needs` names them (local names of that app).
 * Anything else is returned unchanged.
 *
 *   const res = await fromRootstock("acme.crm.web", await env.RS.app("acme.crm.web").fetch("/deals"), { needs: ["deals.read"] });
 */
export async function fromRootstock(appId: string, res: Response, options: { needs?: string[] } = {}): Promise<Response> {
  if (res.status !== 403) return res;
  let body: unknown;
  try {
    body = await res.clone().json();
  } catch {
    return res;
  }
  if (requiredPermissions(body)) return res;
  const e = (body as { error?: { code?: unknown; detail?: { missing?: unknown } } }).error;
  const missing = e?.detail?.missing;
  if (e?.code !== "E_FORBIDDEN") return res;
  if (Array.isArray(missing) && missing.length > 0 && missing.every((m) => typeof m === "string")) return needDelegation(missing.map((m) => `app:${appId}:${m}`));
  if (options.needs?.length) return needDelegation(options.needs.map((m) => `app:${appId}:${m}`));
  return res;
}

/** Throws PermissionRequiredError when a response is a permission request. */
export async function throwIfPermissionRequired(res: Response): Promise<void> {
  if (res.status !== 403) return;
  try {
    const perms = requiredPermissions(await res.clone().json());
    if (perms) throw new PermissionRequiredError(perms);
  } catch (e) {
    if (e instanceof PermissionRequiredError) throw e;
  }
}
