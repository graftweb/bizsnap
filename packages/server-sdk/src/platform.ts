import { PLATFORM_APP, type AuditEntry } from "@bizsnap/sdk";
import { call, jsonInit, type WithRS } from "./http.js";

export { BizSnapError } from "./http.js";
export type { WithRS } from "./http.js";

export interface NotifyInput {
  /** User ids, at most 100. */
  to: string[];
  title: string;
  body?: string;
  /** Where the notification leads: a Shell path such as "/crm/deals/42". */
  path?: string;
  level?: "info" | "success" | "warning" | "error";
  /** Sent at most once per recipient with this key (from this app). */
  dedupKey?: string;
}

export interface PlatformOptions {
  /**
   * "app": with this app's own permissions (cron, queues), the sender is the app. Default: while handling a user's
   * request, for that user, who must have allowed the delegated permission.
   */
  as?: "app";
}

/**
 * The platform app (bizsnap.platform): notifications and the business audit log. Calls for a user need the
 * delegated permission ("app:bizsnap.platform:notify.send", "app:bizsnap.platform:audit.write"); when the user has
 * not allowed it, the call throws PermissionRequiredError: return its toResponse() to let the Shell ask.
 */
export function platform(env: WithRS, options: PlatformOptions = {}) {
  const app = env.RS.app(PLATFORM_APP, options.as === "app" ? { as: "app" } : {});
  return {
    /** Sends a notification; resolves with the ids of the ones created (deduplicated ones are left out). */
    notify: (input: NotifyInput) => call<{ ids: string[] }>(app, "/notify", jsonInit("POST", input)),
    /** Records a business audit entry. Who did it, and through which apps, comes from the gateway. */
    audit: (entry: AuditEntry) => call<{ id: string }>(app, "/audit", jsonInit("POST", entry)),
  };
}
