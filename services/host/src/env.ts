/** The bindings and variables of the host Worker. */
export interface Env {
  DB: D1Database;
  /** Uploaded packages, and the front ends and static files taken out of them. */
  PACKAGES: R2Bucket;
  /** One object per tenant that runs install jobs (alarms); without it jobs run after the response. */
  INSTALLER?: DurableObjectNamespace;
  /** One object per tenant that holds its sessions' live event streams (SSE); without it there are no live events. */
  HUB?: DurableObjectNamespace;
  /** "subdomain": the tenant is the first label of <tenant>.<BASE_DOMAIN>; "single": always DEFAULT_TENANT; "header": X-BizSnap-Tenant or DEFAULT_TENANT (development). */
  TENANT_MODE: "subdomain" | "single" | "header";
  /**
   * "1" lets a deployment run in "header" mode, for a preview with several tenants on one address. Without it
   * "header" mode only answers requests to localhost.
   */
  ALLOW_HEADER_TENANT?: string;
  BASE_DOMAIN?: string;
  DEFAULT_TENANT?: string;
  /** The Shell's public URL in "single" and "header" modes (the host API is <PUBLIC_URL>/host/v1). */
  PUBLIC_URL?: string;
  /**
   * Other origins the Shell is served from, comma separated, besides the backend's own: the Vite dev server in
   * development. Writes from anywhere else are refused (CSRF).
   */
  SHELL_ORIGINS?: string;
  /** The Rootstock gateway. */
  ROOTSTOCK_URL: string;
  /** The Graft runtime origin the Shell's apps run on, for the page's CSP; default https://{app}.graftrun.top. */
  GRAFT_RUNTIME_ORIGIN?: string;
  /** Prefix of the issuer of every tenant's user assertions: <ISSUER_BASE>/t/<tenant>. */
  ISSUER_BASE: string;
  /**
   * The Rootstock location hint of tenants created without one (wnam, enam, sam, weur, eeur, apac, oc, afr, me):
   * where their data is created on Cloudflare. Unset or empty: no hint.
   */
  DEFAULT_TENANT_LOCATION?: string;
  /** Rootstock's operator key, to register tenants. */
  ROOTSTOCK_OPERATOR_KEY?: string;
  /** The key of this service's operator API. */
  OPERATOR_KEY?: string;
  /** Seals the tenants' signing keys. At least 32 characters. */
  KEY_ENCRYPTION_KEY: string;
  /** Set by the deploy script, different for every deployment; /api/health shows it, so that the script can tell when the new version answers. */
  BUILD_ID?: string;
  /** Optional: reach Rootstock through a service binding instead of the public URL (same account). */
  ROOTSTOCK?: Fetcher;
}
