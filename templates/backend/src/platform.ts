// Calls to the BizSnap platform app (notifications, business audit), for the signed-in user. Each needs a
// delegated permission the package names in bizsnap.json "delegated". When the user has not allowed it yet, the
// platform (or the gateway) refuses, and the route answers BIZSNAP_PERMISSION_REQUIRED (see answerPermissions),
// so that the Shell asks the user and retries.
// TODO: replace with @bizsnap/server-sdk (platform(env).notify / audit) once it is published.
import { PLATFORM_APP, appPermission, permissionRequired, requiredPermissions } from "@bizsnap/sdk";
import type { WorkerEnv } from "@graftweb/rootstock";

/** The user has not allowed these permissions to the app yet: the Shell can ask. */
export class PermissionRequired extends Error {
  constructor(readonly permissions: string[]) {
    super("needs " + permissions.join(", "));
  }
}

/** The platform app refused or failed for another reason (or is not there: rootstock dev runs only this app). */
export class PlatformFailed extends Error {}

export interface Notification {
  /** User ids, at most 100. */
  to: string[];
  title: string;
  body?: string;
  /** Where the notification leads, as a Shell path. */
  path?: string;
  level?: "info" | "success" | "warning" | "error";
  /** Notifications with the same key are sent once. */
  dedupKey?: string;
}

export interface AuditRecord {
  /** "<object>.<verb>", such as "stock.adjust". The platform adds who, which app and when. */
  action: string;
  target?: { type: string; id: string; label?: string };
  /** At most 8 KiB as JSON. */
  data?: Record<string, unknown>;
}

async function post(env: WorkerEnv<unknown>, path: string, body: unknown): Promise<void> {
  const res = await env.RS.app(PLATFORM_APP).fetch("https://platform" + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.ok) return;
  const answer = (await res.json().catch(() => ({}))) as { error?: { code?: string; detail?: { missing?: unknown } } };
  if (res.status === 403) {
    // The platform asks for the permission by its full name.
    const asked = requiredPermissions(answer);
    if (asked) throw new PermissionRequired(asked);
    // The gateway names the target's missing scopes locally.
    const missing = answer.error?.detail?.missing;
    if (answer.error?.code === "E_FORBIDDEN" && Array.isArray(missing) && missing.length) {
      throw new PermissionRequired(missing.map((s) => appPermission(PLATFORM_APP, String(s))));
    }
  }
  // E_SCOPE_NOT_GRANTED among them: the administrator's grant lacks it, which no dialog can give.
  throw new PlatformFailed("the platform app answered " + res.status + (answer.error?.code ? " " + answer.error.code : ""));
}

export const notify = (env: WorkerEnv<unknown>, n: Notification) => post(env, "/notify", n);
export const audit = (env: WorkerEnv<unknown>, r: AuditRecord) => post(env, "/audit", r);

/**
 * Wraps a fetch handler: a PermissionRequired thrown in it becomes the 403 the Shell knows to ask for, and a
 * PlatformFailed a 502.
 */
export function answerPermissions<A extends unknown[]>(handler: (request: Request, ...rest: A) => Promise<Response>) {
  return async (request: Request, ...rest: A): Promise<Response> => {
    try {
      return await handler(request, ...rest);
    } catch (e) {
      if (e instanceof PermissionRequired) return Response.json(permissionRequired(e.permissions), { status: 403 });
      if (e instanceof PlatformFailed) {
        console.error(e.message);
        return Response.json({ error: { code: "PLATFORM_FAILED", message: e.message } }, { status: 502 });
      }
      throw e;
    }
  };
}
