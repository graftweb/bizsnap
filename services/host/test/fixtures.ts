/** .bizsnap packages for tests, built in memory. */
import { strToU8, zipSync } from "fflate";
import { pack, type BizSnapManifest } from "@bizsnap/manifest";

// A fixed time: the same files make the same bytes (ZIP entries carry their time), whenever the test runs.
const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])), { mtime: new Date("1980-01-01T00:00:00Z") });

export interface FixtureApp {
  id: string;
  version?: string;
  graft?: boolean;
  scopes?: Record<string, { description?: string }>;
  requests?: { app?: string[]; delegate?: string[]; offline?: boolean };
  secrets?: { name: string; required?: boolean }[];
  resources?: Record<string, unknown>;
  egress?: string[];
  /** Changes the backend's code (and so its digest). */
  code?: string;
}

export function graftPackage(id: string, version: string): Uint8Array {
  return zip({ "graft.json": JSON.stringify({ graft: 1, id, version, routing: { bindable: true } }), "index.html": "<!doctype html><title>" + id + "</title>" });
}

export function rootstockPackage(a: FixtureApp, version: string): Uint8Array {
  return zip({
    "rootstock.json": JSON.stringify({
      rootstock: 1,
      id: a.id,
      version,
      compatibilityDate: "2026-12-01",
      ...(a.resources ? { resources: a.resources } : {}),
      ...(a.secrets ? { secrets: a.secrets } : {}),
      ...(a.egress ? { egress: a.egress } : {}),
      auth: { scopes: a.scopes ?? { "items.read": {} }, ...(a.requests ? { requests: a.requests } : {}) },
    }),
    "worker/index.js": a.code ?? "export default { fetch() { return new Response('ok') } }",
  });
}

export function bizsnapPackage(m: Omit<BizSnapManifest, "bizsnap" | "apps"> & { apps: FixtureApp[] }): Uint8Array {
  const files = new Map<string, Uint8Array>();
  const manifest: BizSnapManifest = {
    ...m,
    bizsnap: 1,
    apps: m.apps.map((a) => ({ id: a.id, ...(a.graft !== false ? { graft: `apps/${a.id}.graft` } : {}), rootstock: `backends/${a.id}.rootstock` })),
  };
  files.set("bizsnap.json", strToU8(JSON.stringify(manifest)));
  for (const a of m.apps) {
    if (a.graft !== false) files.set(`apps/${a.id}.graft`, graftPackage(a.id, a.version ?? m.version));
    files.set(`backends/${a.id}.rootstock`, rootstockPackage(a, a.version ?? m.version));
  }
  files.set("assets/icon.svg", strToU8("<svg xmlns='http://www.w3.org/2000/svg'/>"));
  return pack(files);
}

/** A CRM package: one app with a route, a widget and a shortcut, asking for platform and directory access. */
export function crm(version = "1.0.0", extra: Partial<FixtureApp> = {}): Uint8Array {
  return bizsnapPackage({
    id: "acme.crm",
    version,
    name: { "zh-CN": "客户管理", en: "CRM" },
    icon: "assets/icon.svg",
    apps: [
      {
        id: "acme.crm.web",
        scopes: { "deals.read": {}, "deals.write": {} },
        requests: { app: ["app:bizsnap.platform:notify.send"], delegate: ["app:bizsnap.platform:notify.send", "host:users.read"] },
        resources: { DB: { type: "sql" } },
        secrets: [{ name: "API_KEY", required: true }],
        ...extra,
      },
    ],
    routes: [{ path: "/crm", app: "acme.crm.web" }],
    widgets: [{ id: "pipeline", app: "acme.crm.web", route: "/widgets/pipeline", title: "Pipeline", permissions: ["app:acme.crm.web:deals.read"] }],
    shortcuts: [{ id: "crm-home", title: "CRM", path: "/crm", icon: "assets/icon.svg" }],
    delegated: { "app:bizsnap.platform:notify.send": { reason: "Tell owners" }, "host:users.read": { reason: "Pick owners" } },
    exports: { scopes: ["app:acme.crm.web:deals.read"] },
    roles: { "crm.user": { name: "CRM user", permissions: ["app:acme.crm.web:*"] } },
  });
}
