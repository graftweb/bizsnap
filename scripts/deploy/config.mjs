/*
 * The configuration of a deployment of the host Worker, and the wrangler configuration made from it. Pure functions,
 * so that they can be tested; scripts/deploy.mjs and scripts/smoke.mjs do the work.
 */

/** Settings and the environment variables that give or override them. */
export const ENV_KEYS = {
  accountId: "CLOUDFLARE_ACCOUNT_ID",
  workerName: "BIZSNAP_WORKER_NAME",
  d1Name: "BIZSNAP_D1_NAME",
  r2Bucket: "BIZSNAP_R2_BUCKET",
  tenantMode: "BIZSNAP_TENANT_MODE",
  baseDomain: "BIZSNAP_BASE_DOMAIN",
  zoneName: "BIZSNAP_ZONE_NAME",
  publicUrl: "BIZSNAP_PUBLIC_URL",
  defaultTenant: "BIZSNAP_DEFAULT_TENANT",
  rootstockUrl: "BIZSNAP_ROOTSTOCK_URL",
  rootstockService: "BIZSNAP_ROOTSTOCK_SERVICE",
  issuerBase: "BIZSNAP_ISSUER_BASE",
  graftRuntimeOrigin: "BIZSNAP_GRAFT_RUNTIME_ORIGIN",
  placement: "BIZSNAP_PLACEMENT",
  defaultTenantLocation: "BIZSNAP_DEFAULT_TENANT_LOCATION",
};

/** Rootstock's location hints (LOCATION_HINTS of @graftweb/rootstock-protocol), for defaultTenantLocation. */
export const LOCATION_HINTS = ["wnam", "enam", "sam", "weur", "eeur", "apac", "oc", "afr", "me"];

/** The Graft runtime of the Shell's apps, unless graftRuntimeOrigin says otherwise. */
export const DEFAULT_GRAFT_RUNTIME = "https://{app}.graftrun.top";

/** Deployment names that may not run in "header" mode. */
const PRODUCTION = new Set(["prod", "production"]);

/** The Worker's secrets, read from environment variables of the same names. */
export const SECRETS = ["OPERATOR_KEY", "ROOTSTOCK_OPERATOR_KEY", "KEY_ENCRYPTION_KEY"];

const NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TENANT = NAME;
const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** JSON with comments and trailing commas (wrangler.jsonc) to a value. Strings may contain comment markers. */
export function parseJsonc(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (ch === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (ch === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2);
      if (i < 0) throw new Error("unterminated comment");
      i++;
    } else out += ch;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

function httpsUrl(value, what, { allowHttp = false } = {}) {
  let u;
  try {
    u = new URL(value);
  } catch {
    throw new Error(`${what} is not a URL: ${value}`);
  }
  if (u.protocol !== "https:" && !(allowHttp && u.protocol === "http:")) throw new Error(`${what} must be https: ${value}`);
  return u.origin + u.pathname.replace(/\/+$/, "");
}

/**
 * The deployment named `name`: the settings of the config file (may be empty), each overridden by its environment
 * variable. Throws with every problem at once.
 */
export function resolveConfig(name, file = {}, env = {}) {
  const problems = [];
  if (!NAME.test(name)) problems.push(`the deployment name must be lowercase letters, digits and dashes: ${name}`);
  const get = (key) => {
    const v = env[ENV_KEYS[key]] ?? file[key];
    return v === undefined || v === null || v === "" ? undefined : String(v);
  };
  let extraVars = file.vars ?? {};
  if (env.BIZSNAP_VARS) {
    try {
      extraVars = { ...extraVars, ...JSON.parse(env.BIZSNAP_VARS) };
    } catch {
      problems.push("BIZSNAP_VARS is not JSON");
    }
  }
  const workerName = get("workerName") ?? `bizsnap-host-${name}`;
  const c = {
    name,
    accountId: get("accountId"),
    workerName,
    d1Name: get("d1Name") ?? workerName,
    r2Bucket: get("r2Bucket") ?? `${workerName}-packages`,
    baseDomain: get("baseDomain")?.toLowerCase(),
    publicUrl: get("publicUrl"),
    defaultTenant: get("defaultTenant"),
    rootstockService: get("rootstockService"),
    graftRuntimeOrigin: get("graftRuntimeOrigin") ?? DEFAULT_GRAFT_RUNTIME,
    defaultTenantLocation: get("defaultTenantLocation"),
    vars: extraVars,
  };
  c.tenantMode = get("tenantMode") ?? (c.baseDomain ? "subdomain" : "single");
  // Smart Placement runs the Worker near D1 and Rootstock when that is faster than near the caller.
  c.placement = get("placement") ?? (PRODUCTION.has(name) ? "smart" : "off");
  if (c.placement !== "smart" && c.placement !== "off") problems.push(`placement must be "smart" or "off": ${c.placement}`);
  if (c.defaultTenantLocation !== undefined && !LOCATION_HINTS.includes(c.defaultTenantLocation)) problems.push(`defaultTenantLocation must be one of ${LOCATION_HINTS.join(", ")}: ${c.defaultTenantLocation}`);
  for (const k of ["workerName", "d1Name", "r2Bucket"]) if (!NAME.test(c[k])) problems.push(`${k} must be lowercase letters, digits and dashes: ${c[k]}`);

  const rootstockUrl = get("rootstockUrl");
  if (!rootstockUrl) problems.push(`the Rootstock gateway is missing (rootstockUrl or ${ENV_KEYS.rootstockUrl})`);
  else {
    try {
      c.rootstockUrl = httpsUrl(rootstockUrl, "rootstockUrl");
    } catch (e) {
      problems.push(e.message);
    }
  }

  if (c.tenantMode === "subdomain") {
    if (!c.baseDomain || !DOMAIN.test(c.baseDomain)) problems.push(`subdomain mode needs a base domain (baseDomain or ${ENV_KEYS.baseDomain})`);
    else {
      c.zoneName = get("zoneName") ?? c.baseDomain;
      c.routes = [{ pattern: `*.${c.baseDomain}/*`, zone_name: c.zoneName }];
      c.workersDev = false;
      c.opsUrl = `https://ops.${c.baseDomain}`;
      c.tenantUrl = (t) => `https://${t}.${c.baseDomain}`;
    }
    delete c.publicUrl;
    delete c.defaultTenant;
  } else if (c.tenantMode === "single" || c.tenantMode === "header") {
    // "header": a preview on one address whose callers pick the tenant (X-BizSnap-Tenant), so that the smoke
    // test can make tenants of its own. The Worker accepts it only with ALLOW_HEADER_TENANT=1.
    if (c.tenantMode === "header") {
      if (PRODUCTION.has(name)) problems.push(`"header" mode is for previews, not for the deployment ${name}`);
      c.tenantHeader = true;
    }
    if (!c.defaultTenant || !TENANT.test(c.defaultTenant)) problems.push(`single mode needs the tenant id (defaultTenant or ${ENV_KEYS.defaultTenant})`);
    if (!c.publicUrl) problems.push(`single mode needs the Shell's URL (publicUrl or ${ENV_KEYS.publicUrl})`);
    else {
      try {
        c.publicUrl = new URL(httpsUrl(c.publicUrl, "publicUrl")).origin;
        const host = new URL(c.publicUrl).hostname;
        // A workers.dev address needs no route; any other is a custom domain of the Worker.
        c.workersDev = host.endsWith(".workers.dev");
        c.routes = c.workersDev ? [] : [{ pattern: host, custom_domain: true }];
        if (c.workersDev && host.split(".")[0] !== c.workerName) problems.push(`publicUrl ${c.publicUrl} is not the workers.dev address of the Worker ${c.workerName}`);
        c.opsUrl = c.publicUrl;
        c.tenantUrl = () => c.publicUrl;
      } catch (e) {
        problems.push(e.message);
      }
    }
    delete c.baseDomain;
  } else problems.push(`tenantMode must be "subdomain", "single" or "header" (previews): ${c.tenantMode}`);

  const issuerBase = get("issuerBase") ?? (c.tenantMode === "subdomain" ? (c.baseDomain ? `https://${c.baseDomain}` : undefined) : c.publicUrl);
  if (issuerBase) {
    try {
      c.issuerBase = httpsUrl(issuerBase, "issuerBase");
    } catch (e) {
      problems.push(e.message);
    }
  }
  if (problems.length) throw new Error("the deployment configuration has problems:\n  - " + problems.join("\n  - "));
  return c;
}

/** The Worker's variables. */
export function workerVars(c) {
  return {
    TENANT_MODE: c.tenantMode,
    ...(c.tenantMode === "subdomain" ? { BASE_DOMAIN: c.baseDomain } : { DEFAULT_TENANT: c.defaultTenant, PUBLIC_URL: c.publicUrl }),
    ...(c.tenantMode === "header" ? { ALLOW_HEADER_TENANT: "1" } : {}),
    ROOTSTOCK_URL: c.rootstockUrl,
    ISSUER_BASE: c.issuerBase,
    GRAFT_RUNTIME_ORIGIN: c.graftRuntimeOrigin,
    ...(c.defaultTenantLocation ? { DEFAULT_TENANT_LOCATION: c.defaultTenantLocation } : {}),
    ...(c.buildId ? { BUILD_ID: c.buildId } : {}),
    ...c.vars,
  };
}

/** services/host/wrangler.jsonc (parsed) with the deployment's names, ids, variables and routes. */
export function wranglerConfig(base, c, d1Id) {
  const w = structuredClone(base);
  w.name = c.workerName;
  if (c.accountId) w.account_id = c.accountId;
  if (!w.d1_databases?.length || !w.r2_buckets?.length) throw new Error("wrangler.jsonc has no D1 database or R2 bucket to fill in");
  w.d1_databases[0] = { ...w.d1_databases[0], database_name: c.d1Name, database_id: d1Id };
  w.r2_buckets[0] = { ...w.r2_buckets[0], bucket_name: c.r2Bucket };
  w.vars = workerVars(c);
  w.routes = c.routes;
  w.workers_dev = c.workersDev;
  if (c.placement === "smart") w.placement = { mode: "smart" };
  else delete w.placement;
  if (c.rootstockService) w.services = [...(w.services ?? []).filter((s) => s.binding !== "ROOTSTOCK"), { binding: "ROOTSTOCK", service: c.rootstockService }];
  return w;
}

/**
 * Which secrets to upload: the missing ones from the environment, and with `update` the present ones too, except the
 * key encryption key (changing it locks every tenant out of its signing key). Throws for a missing one without value.
 */
export function secretsToSet(existing, env, { update = false } = {}) {
  const have = new Set(existing);
  const out = {};
  const problems = [];
  for (const name of SECRETS) {
    const value = env[name];
    if (!have.has(name)) {
      if (!value) problems.push(`${name} is not set on the Worker yet: give it in the environment variable ${name}`);
      else if (name === "KEY_ENCRYPTION_KEY" && value.length < 32) problems.push("KEY_ENCRYPTION_KEY must have at least 32 characters");
      else out[name] = value;
    } else if (update && value && name !== "KEY_ENCRYPTION_KEY") out[name] = value;
  }
  if (problems.length) throw new Error(problems.join("\n"));
  return out;
}
