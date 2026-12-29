import type { Source, Target } from "@graftweb/protocol";
import type { CatalogIndex } from "../catalog";

/** The app id a call targets, or "host". */
function targetApp(target: Target): string {
  return typeof target === "string" ? target : target.app;
}

/** A draft "<id>--draft-<n>" belongs to the package of its base app. */
function baseId(appId: string): string {
  const i = appId.indexOf("--");
  return i < 0 ? appId : appId.slice(0, i);
}

/**
 * Whether one app may call another app's methods or subscribe to its events: apps of the same package may, and an
 * app may reach the apps of a package its own package requires. The host's methods check their callers themselves.
 * Synchronous on purpose: Graft's router treats anything but false as allowed.
 */
export function appMayReach(index: CatalogIndex, from: string, to: string): boolean {
  const a = index.appPackage.get(baseId(from));
  const b = index.appPackage.get(baseId(to));
  if (!a || !b) return false;
  if (a.id === b.id) return true;
  return Object.hasOwn(a.requires?.packages ?? {}, b.id);
}

export interface ShellPolicy {
  canCall(caller: Source, target: Target, method: string): boolean;
  canSubscribe(subscriber: Source, source: Source | string, event: string): boolean;
}

export function shellPolicy(index: () => CatalogIndex): ShellPolicy {
  return {
    canCall(caller, target) {
      if (caller.kind === "host") return true;
      const to = targetApp(target);
      if (to === "host") return true;
      return appMayReach(index(), caller.appId, to);
    },
    canSubscribe(subscriber, source) {
      if (subscriber.kind === "host") return true;
      const from = typeof source === "string" ? source : source.kind === "host" ? "host" : source.appId;
      // Graft asks again for every emission with the concrete emitter, so a wildcard needs no answer here.
      if (from === "host") return true;
      return appMayReach(index(), subscriber.appId, from);
    },
  };
}
