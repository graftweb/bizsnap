import type { NavTarget } from "@bizsnap/sdk";
import { GraftError } from "@graftweb/protocol";
import { shellPathFor, type CatalogIndex } from "../catalog";

const CONTROL = /[\u0000-\u001f\u007f\\]/;

/** The Shell path a navigation target leads to. Only paths of this Shell: never another origin. */
export function resolveNavTarget(index: CatalogIndex, target: NavTarget): string {
  if (!target || typeof target !== "object") throw new TypeError("target must be { path } or { app, route? }");
  if ("path" in target) {
    const p = target.path;
    if (typeof p !== "string" || !p.startsWith("/") || p.startsWith("//") || CONTROL.test(p) || p.length > 2048) {
      throw new TypeError("path must be a Shell path starting with a single \"/\"");
    }
    const url = new URL(p, "https://shell.invalid");
    return url.pathname + url.search + url.hash;
  }
  if (typeof target.app !== "string") throw new TypeError("app must be an app id");
  const route = target.route ?? "/";
  if (typeof route !== "string" || CONTROL.test(route) || route.length > 2048) throw new TypeError("route must be a string");
  const path = shellPathFor(index, target.app, route);
  if (!path) throw new GraftError("E_NOT_FOUND_APP", target.app + " has no Shell route for " + route);
  return path;
}
