/*
 * The security headers of the Shell's page (index.html, which the assets return for every Shell path). The Shell
 * runs its apps in frames of the Graft runtime origin and calls their backends at the Rootstock gateway; nothing else
 * leaves the page's own origin.
 */

/** The public runtime origin of Graft (@graftweb/host's DEFAULT_RUNTIME_ORIGIN). */
export const DEFAULT_RUNTIME_ORIGIN = "https://{app}.graftrun.top";

export interface ShellHeaderOptions {
  /** The runtime origin template, "https://{app}.<domain>" or one origin. */
  runtimeOrigin?: string | undefined;
  /** The Rootstock gateway (ROOTSTOCK_URL). */
  rootstockUrl?: string | undefined;
  /** HSTS only over https. */
  https: boolean;
}

/** The CSP source for the runtime origin template: {app} becomes a wildcard label. */
export function runtimeSource(template: string): string {
  const url = new URL(template.replace("{app}", "graft-app-key"));
  const host = url.host.replace(/^graft-app-key\./, "*.");
  return url.protocol + "//" + host;
}

function originOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

export function shellHeaders(o: ShellHeaderOptions): Record<string, string> {
  const runtime = runtimeSource(o.runtimeOrigin || DEFAULT_RUNTIME_ORIGIN);
  const gateway = originOf(o.rootstockUrl);
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    // React and the toaster set styles at run time.
    "style-src 'self' 'unsafe-inline'",
    // Tenant logos and avatars may be anywhere on https.
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self'" + (gateway ? " " + gateway : ""),
    "frame-src " + runtime,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  const headers: Record<string, string> = {
    "Content-Security-Policy": csp,
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    // The Shell itself uses none of these. Apps may get some of them (a scanner's camera, a field app's location),
    // but only through the allow attribute that Graft puts on their frame for what they were granted; the others are
    // off for every frame.
    "Permissions-Policy": [
      ...["camera", "microphone", "geolocation", "fullscreen", "clipboard-read"].map((f) => f + '=("' + runtime + '")'),
      'clipboard-write=(self "' + runtime + '")',
      ...["payment", "usb", "serial", "hid", "display-capture"].map((f) => f + "=()"),
    ].join(", "),
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
  };
  if (o.https) headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  return headers;
}

/** A response of the assets with the page's headers when it is HTML; anything else as it is. */
export function withShellHeaders(res: Response, o: ShellHeaderOptions): Response {
  if (!(res.headers.get("content-type") ?? "").startsWith("text/html")) return res;
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(shellHeaders(o))) out.headers.set(k, v);
  return out;
}
