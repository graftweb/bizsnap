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
 * refusals that name what is missing become a permission request with full names, so that the Shell can ask the user:
 * E_CONSENT_REQUIRED and E_FORBIDDEN with detail.permissions (full names; the Host puts what the user allowed into
 * the ceiling of the user's token), and E_FORBIDDEN from the other app's requireScope, with detail.missing in its own
 * scope names. When the target declares no scope the user could allow, the gateway refuses with E_FORBIDDEN and no
 * names: `needs` names them (local names of that app). Anything else, such as E_SCOPE_NOT_GRANTED (the app's grant,
 * for an administrator), is returned unchanged.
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
  const e = (body as { error?: { code?: unknown; detail?: { missing?: unknown; permissions?: unknown } } }).error;
  if (e?.code !== "E_FORBIDDEN" && e?.code !== "E_CONSENT_REQUIRED") return res;
  if (isNames(e.detail?.permissions)) return needDelegation(e.detail.permissions);
  if (e.code !== "E_FORBIDDEN") return res;
  if (isNames(e.detail?.missing)) return needDelegation(e.detail.missing.map((m) => `app:${appId}:${m}`));
  if (options.needs?.length) return needDelegation(options.needs.map((m) => `app:${appId}:${m}`));
  return res;
}

function isNames(v: unknown): v is string[] {
  return Array.isArray(v) && v.length > 0 && v.every((m) => typeof m === "string");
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
