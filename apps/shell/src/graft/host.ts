import { createHost, DEFAULT_RUNTIME_ORIGIN, type GraftHost, type HostContext, type HostPolicy } from "@graftweb/host";
import type { UserInfo } from "@bizsnap/sdk";
import { runtimeOrigin } from "virtual:graft/runtime";
import type { CatalogIndex } from "../catalog";
import { shellPolicy } from "./policy";

export interface ShellHostOptions {
  index: () => CatalogIndex;
  theme: { mode: "light" | "dark"; tokens?: Record<string, string> };
  locale: string;
  user: UserInfo;
  /** app.navigateHost: the Shell navigates and answers true, or refuses. */
  onNavigateRequest: NonNullable<HostPolicy["onNavigateRequest"]>;
}

/** What apps see of the signed-in user in Graft's context: display information and the time zone. */
export function userContext(u: UserInfo): Pick<HostContext, "user" | "timeZone"> {
  return { user: { id: u.id, displayName: u.name, ...(u.avatarUrl ? { avatar: u.avatarUrl } : {}) }, ...(validTimeZone(u.timeZone) ? { timeZone: u.timeZone } : {}) };
}

function validTimeZone(tz: string | undefined): boolean {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** How long the Shell lets a call wait, at most: a backend call may wait while the Shell asks the user. */
export const MAX_CALL_MS = 10 * 60_000;

/** How many app documents may run at once before the least recently used hibernate: fewer on small screens. */
export function maxLiveInstances(): number {
  return typeof matchMedia === "function" && matchMedia("(max-width: 767px)").matches ? 3 : 8;
}

/** The Graft host of the Shell: the runtime origin, the Shell's access rules and the context apps see. */
export function createShellHost(o: ShellHostOptions): Promise<GraftHost> {
  const policy = shellPolicy(o.index);
  // VITE_GRAFT_RUNTIME, else the dev server's {app}.localhost in development and the public runtime origin in a build.
  // The host backend's CSP (GRAFT_RUNTIME_ORIGIN) must name the same one.
  const origin = (import.meta.env.VITE_GRAFT_RUNTIME as string | undefined) || runtimeOrigin || DEFAULT_RUNTIME_ORIGIN;
  const salt = import.meta.env.VITE_GRAFT_ORIGIN_SALT as string | undefined;
  return createHost({
    name: "BizSnap",
    runtime: { origin, ...(salt ? { originSalt: salt } : {}) },
    theme: o.theme,
    locale: o.locale,
    ...userContext(o.user),
    policy: {
      canCall: policy.canCall,
      canSubscribe: policy.canSubscribe,
      onNavigateRequest: o.onNavigateRequest,
      maxTimeoutMs: MAX_CALL_MS,
      maxLiveInstances: maxLiveInstances(),
    },
    debug: import.meta.env.DEV,
  });
}
