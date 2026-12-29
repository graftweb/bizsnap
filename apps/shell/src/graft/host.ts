import { createHost, DEFAULT_RUNTIME_ORIGIN, type GraftHost } from "@graftweb/host";
import { runtimeOrigin } from "virtual:graft/runtime";
import type { CatalogIndex } from "../catalog";
import { shellPolicy } from "./policy";

export interface ShellHostOptions {
  index: () => CatalogIndex;
  theme: { mode: "light" | "dark"; tokens?: Record<string, string> };
  locale: string;
}

/** How long the Shell lets a call wait, at most: a permission dialog waits for the user. */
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
    policy: {
      // Synchronous: Graft's router takes anything but false, a Promise included, as allowed.
      canCall: policy.canCall,
      canSubscribe: policy.canSubscribe,
      maxTimeoutMs: MAX_CALL_MS,
      maxLiveInstances: maxLiveInstances(),
    },
    debug: import.meta.env.DEV,
  });
}
