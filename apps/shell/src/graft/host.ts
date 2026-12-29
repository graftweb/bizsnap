import { createHost, type GraftHost } from "@graftweb/host";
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

/** The Graft host of the Shell: the runtime origin, the Shell's access rules and the context apps see. */
export function createShellHost(o: ShellHostOptions): Promise<GraftHost> {
  const policy = shellPolicy(o.index);
  const origin = (import.meta.env.VITE_GRAFT_RUNTIME as string | undefined) || runtimeOrigin;
  const salt = import.meta.env.VITE_GRAFT_ORIGIN_SALT as string | undefined;
  return createHost({
    name: "BizSnap",
    ...(origin || salt ? { runtime: { ...(origin ? { origin } : {}), ...(salt ? { originSalt: salt } : {}) } } : {}),
    theme: o.theme,
    locale: o.locale,
    policy: {
      // Synchronous: Graft's router takes anything but false, a Promise included, as allowed.
      canCall: policy.canCall,
      canSubscribe: policy.canSubscribe,
      maxTimeoutMs: MAX_CALL_MS,
    },
    debug: import.meta.env.DEV,
  });
}
