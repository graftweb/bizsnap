/*
 * The side panel lives in the Shell URL: "panel" names its app, and "panel.route" is the app's route, which Graft
 * binds to the app ({ param }) and leaves out at the app's root. So the panel survives a reload and goes away with
 * Back.
 */

export const PANEL_PARAM = "panel";
export const PANEL_ROUTE_PARAM = "panel.route";

/** The host parameters of path bindings, so that they leave the panel's parameters to the Shell. */
export const PANEL_HOST_PARAMS = [PANEL_PARAM, PANEL_PARAM + ".*"];

const APP_ID = /^[a-z0-9][a-z0-9.-]{0,127}$/;

/** The app a URL's search opens in the panel, if any. */
export function panelOf(search: string): string | undefined {
  const app = new URLSearchParams(search).get(PANEL_PARAM);
  return app && APP_ID.test(app) ? app : undefined;
}

function rebuild(pathname: string, params: URLSearchParams, hash: string): string {
  const q = params.toString();
  return pathname + (q ? "?" + q : "") + hash;
}

function withoutPanels(search: string): URLSearchParams {
  const params = new URLSearchParams(search);
  for (const k of [...params.keys()]) if (k === PANEL_PARAM || k.startsWith(PANEL_PARAM + ".")) params.delete(k);
  return params;
}

/** The location with the panel on an app's route instead of any other panel. */
export function withPanel(loc: { pathname: string; search: string; hash: string }, app: string, route: string): string {
  const params = withoutPanels(loc.search);
  params.set(PANEL_PARAM, app);
  if (route !== "/") params.set(PANEL_ROUTE_PARAM, route);
  return rebuild(loc.pathname, params, loc.hash);
}

/** The location with no panel. */
export function withoutPanel(loc: { pathname: string; search: string; hash: string }): string {
  return rebuild(loc.pathname, withoutPanels(loc.search), loc.hash);
}
