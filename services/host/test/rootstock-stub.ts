/** A stand-in for the Rootstock gateway: records every call, keeps apps' grants and deployments, and answers what the host needs. */
export interface StubCall {
  method: string;
  path: string;
  body: unknown;
}

export function decodeJwt(token: string): Record<string, unknown> {
  const part = token.split(".")[1]!;
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

export interface StubDeployment {
  id: string;
  appId: string;
  digest: string;
  version: string;
  schemaVersion: number;
  status: string;
  createdAt: number;
  error?: { code: string; message: string };
}

export interface StubApp {
  grant?: Record<string, unknown> & { revision: number };
  deployments: StubDeployment[];
  active: string | null;
  packages: Set<string>;
  secrets: Set<string>;
  resources?: unknown;
}

const error = (status: number, code: string, message = code, detail?: unknown) => Response.json({ error: { code, message, ...(detail ? { detail } : {}) } }, { status });

export interface StubMissing {
  app: { resource: string; access: string[] }[];
  delegate: { resource: string; access: string[] }[];
  offline: boolean;
  egress: string[];
  public: string[];
}

export interface StubGroup {
  id: string;
  status: "running" | "active" | "failed";
  createdAt: number;
  items: { appId: string; digest: string; deployment: string; status: string }[];
  error?: { code: string; message: string; appId?: string };
  rollbackOf?: string;
  /** Each app's active deployment before the group. */
  before: Record<string, string | null>;
}

export function createRootstockStub() {
  const calls: StubCall[] = [];
  /** Rootstock's published keys (GET /.well-known/jwks.json). */
  const jwks: { keys: unknown[] } = { keys: [] };
  /** Answers for app paths on the gateway (/<tenant>/<appId>/…), by "<appId> <path>". */
  const gateway = new Map<string, (req: Request) => Response | Promise<Response>>();
  const apps = new Map<string, StubApp>();
  /** Rootstock's audit log (GET /v1/audit), newest first. */
  const audit: Record<string, unknown>[] = [];
  /** App ids whose next deployments fail their smoke check. */
  const failing = new Set<string>();
  /** What each app's grant lacks for its packages (GET packages/{digest}/auth-requests, requireGrant); nothing when absent. */
  const missing = new Map<string, StubMissing>();
  const groups = new Map<string, StubGroup>();
  /** Registered tenants, by id. */
  const tenants = new Map<string, Record<string, unknown>>();
  /** Calls answered with a 500, by "<method> <path>". */
  const refused = new Set<string>();
  /** What the host declared: PUT /v1/host-scopes and /v1/host-api. */
  const hostSide = new Map<string, unknown>();
  /** Calls answered with a 500 once, then as usual. */
  const refusedOnce = new Set<string>();
  const lacks = (id: string) => {
    const x = missing.get(id);
    return !!x && (x.app.length > 0 || x.delegate.length > 0 || x.offline || x.egress.length > 0 || x.public.length > 0);
  };
  const noneMissing = (): StubMissing => ({ app: [], delegate: [], offline: false, egress: [], public: [] });
  const activate = (x: StubApp, dep: StubDeployment) => {
    for (const o of x.deployments) if (o.status === "active") o.status = "superseded";
    x.active = dep.id;
  };
  let n = 0;
  const app = (id: string) => {
    let a = apps.get(id);
    if (!a) apps.set(id, (a = { deployments: [], active: null, packages: new Set(), secrets: new Set() }));
    return a;
  };
  const fetcher = {
    async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      const req = new Request(input, init);
      const url = new URL(req.url);
      const type = req.headers.get("content-type") ?? "";
      const text = req.method === "GET" || req.method === "HEAD" || type.includes("rootstock.package") ? "" : await req.text();
      let body: unknown = text;
      if (type.includes("json") && text) body = JSON.parse(text);
      if (type.includes("x-www-form-urlencoded")) body = Object.fromEntries(new URLSearchParams(text));
      calls.push({ method: req.method, path: url.pathname, body });
      const p = url.pathname;
      if (refused.has(`${req.method} ${p}`) || refusedOnce.delete(`${req.method} ${p}`)) return error(500, "E_INTERNAL", "refused by the test");
      if (p === "/.well-known/jwks.json") return Response.json(jwks);
      const g = /^\/[a-z0-9-]+\/([^/]+)(\/.*)$/.exec(p);
      if (g && !p.startsWith("/v1/")) {
        const h = gateway.get(`${g[1]} ${g[2]}`);
        return h ? h(new Request(req.url, { method: req.method, headers: req.headers, ...(text ? { body: text } : {}) })) : error(404, "E_NOT_FOUND");
      }
      if (p === "/v1/token") {
        const form = body as Record<string, string>;
        const assertion = decodeJwt(form.subject_token!);
        return Response.json({ access_token: "tok-" + ++n, issued_token_type: "urn:ietf:params:oauth:token-type:access_token", token_type: "Bearer", expires_in: 120, scope: String(assertion.scope) });
      }
      const m = /^\/v1\/apps\/([^/]+)(?:\/(.*))?$/.exec(p);
      if (m) {
        const id = decodeURIComponent(m[1]!);
        const rest = m[2] ?? "";
        const a = apps.get(id);
        if (rest === "" && req.method === "DELETE") {
          if (!a?.active) return error(404, "E_NOT_FOUND");
          a.active = null;
          return new Response(null, { status: 204 });
        }
        if (rest === "grant") {
          if (req.method === "GET") return a?.grant ? Response.json(a.grant) : error(404, "E_NOT_FOUND");
          if (req.method === "DELETE") {
            if (!a?.grant) return error(404, "E_NOT_FOUND");
            delete a.grant;
            return new Response(null, { status: 204 });
          }
          const x = app(id);
          const ifMatch = req.headers.get("if-match");
          if (x.grant && ifMatch !== null && Number(ifMatch.replace(/"/g, "")) !== x.grant.revision) return error(409, "E_CONFLICT");
          x.grant = { ...(body as object), appId: id, grantId: "g-" + id, revision: (x.grant?.revision ?? 0) + 1 };
          return Response.json(x.grant);
        }
        const ar = /^packages\/([^/]+)\/auth-requests$/.exec(rest);
        if (ar && req.method === "GET") {
          if (!a?.packages.has(decodeURIComponent(ar[1]!))) return error(404, "E_NOT_FOUND", "no such package");
          return Response.json({ appId: id, version: "x", manifestHash: "h", requested: noneMissing(), missing: missing.get(id) ?? noneMissing(), ...(a.grant ? { grant: a.grant } : {}) });
        }
        if (rest.startsWith("packages/") && req.method === "PUT") {
          app(id).packages.add(rest.slice(9));
          return new Response(null, { status: 200 });
        }
        if (rest === "deployments" && req.method === "GET") {
          if (!a) return error(404, "E_NOT_FOUND");
          return Response.json({ items: [...a.deployments].reverse(), active: a.active });
        }
        if (rest === "deployments" && req.method === "POST") {
          const x = app(id);
          const d = body as { digest: string; expectedActive?: string | null; grant?: Record<string, unknown> & { ifMatch?: number }; requireGrant?: boolean };
          if (!x.packages.has(d.digest)) return error(404, "E_NOT_FOUND", "no such package");
          if (d.expectedActive !== undefined && d.expectedActive !== x.active) return error(409, "E_CONFLICT");
          if (d.grant && (d.grant.ifMatch ?? 0) !== (x.grant?.revision ?? 0)) return error(409, "E_CONFLICT", "the grant changed");
          if (d.requireGrant && lacks(id)) return error(409, "E_SCOPE_NOT_GRANTED", "the grant lacks what the package asks for", { missing: missing.get(id) });
          const dep: StubDeployment & { grantRevision?: number } = { id: "d" + ++n, appId: id, digest: d.digest, version: "x", schemaVersion: 1, status: failing.has(id) ? "failed" : "active", createdAt: Date.now() };
          if (failing.has(id)) dep.error = { code: "E_DEPLOY_CHECK_FAILED", message: "health check failed" };
          else {
            if (d.grant) {
              const { ifMatch: _, ...g } = d.grant;
              x.grant = { ...g, appId: id, grantId: "g-" + id, revision: (x.grant?.revision ?? 0) + 1 };
              dep.grantRevision = x.grant.revision;
            }
            activate(x, dep);
          }
          x.deployments.push(dep);
          return Response.json(dep);
        }
        if (rest === "rollback") {
          if (!a) return error(404, "E_NOT_FOUND");
          const to = a.deployments.find((d) => d.id === (body as { to: string }).to);
          if (!to) return error(409, "E_CONFLICT");
          for (const o of a.deployments) if (o.status === "active") o.status = "superseded";
          const dep: StubDeployment = { ...to, id: "d" + ++n, status: "active", createdAt: Date.now() };
          a.deployments.push(dep);
          a.active = dep.id;
          return Response.json(dep);
        }
        if (rest === "secrets" && req.method === "GET") return Response.json({ items: [...(a?.secrets ?? [])].map((name) => ({ name, set: true })) });
        if (rest.startsWith("secrets/") && req.method === "PUT") {
          app(id).secrets.add(rest.slice(8));
          return Response.json({ name: rest.slice(8), set: true });
        }
        if (rest === "resources" && req.method === "PUT") {
          app(id).resources = body;
          return Response.json({ items: body });
        }
        if (rest === "data" && req.method === "DELETE") return Response.json({ appId: id });
      }
      const pm = /^\/v1\/tenants\/([^/]+)\/placement$/.exec(p);
      if (pm && req.method === "GET") {
        const id = decodeURIComponent(pm[1]!);
        if (!tenants.has(id)) return error(404, "E_NOT_FOUND");
        const hint = (tenants.get(id)!.location as { hint?: string } | undefined)?.hint;
        const wanted = new URL(req.url).searchParams.getAll("app");
        return Response.json({ tenantId: id, platform: "cloudflare", ...(hint ? { hint } : {}), gateway: "HKG", registry: "HKG", auth: "HKG", apps: Object.fromEntries(wanted.map((a) => [a, { DB: "HKG" }])) });
      }
      const tm = /^\/v1\/tenants\/([^/]+)$/.exec(p);
      if (tm) {
        const id = decodeURIComponent(tm[1]!);
        if (req.method === "PUT") {
          tenants.set(id, { ...(body as object), tenantId: id });
          return Response.json(tenants.get(id));
        }
        if (!tenants.has(id)) return error(404, "E_NOT_FOUND");
        if (req.method === "GET") return Response.json(tenants.get(id));
        if (req.method === "DELETE") {
          tenants.delete(id);
          return new Response(null, { status: 204 });
        }
      }
      if (p === "/v1/deployment-groups" && req.method === "POST") {
        const items = (body as { items: { appId: string; digest: string; expectedActive?: string | null; grant?: Record<string, unknown> & { ifMatch?: number }; requireGrant?: boolean }[] }).items;
        for (const it of items) {
          const x = apps.get(it.appId);
          if (!x?.packages.has(it.digest)) return error(404, "E_NOT_FOUND", "no such package");
          if (it.expectedActive !== undefined && it.expectedActive !== x.active) return error(409, "E_CONFLICT");
          if (it.grant && (it.grant.ifMatch ?? 0) !== (x.grant?.revision ?? 0)) return error(409, "E_CONFLICT", "the grant changed", { appId: it.appId });
          if (it.requireGrant && lacks(it.appId)) return error(409, "E_SCOPE_NOT_GRANTED", "the grant lacks what the package asks for", { appId: it.appId, missing: missing.get(it.appId) });
        }
        const g: StubGroup = { id: "grp" + ++n, status: "active", createdAt: Date.now(), items: [], before: {} };
        const bad = items.find((it) => failing.has(it.appId));
        for (const it of items) {
          const x = app(it.appId);
          g.before[it.appId] = x.active;
          if (!bad && it.grant) {
            const { ifMatch: _, ...grant } = it.grant;
            x.grant = { ...grant, appId: it.appId, grantId: "g-" + it.appId, revision: (x.grant?.revision ?? 0) + 1 };
          }
          const dep: StubDeployment = { id: "d" + ++n, appId: it.appId, digest: it.digest, version: "x", schemaVersion: 1, status: bad ? "failed" : "active", createdAt: Date.now() };
          if (!bad) activate(x, dep);
          x.deployments.push(dep);
          g.items.push({ appId: it.appId, digest: it.digest, deployment: dep.id, status: dep.status });
        }
        if (bad) {
          g.status = "failed";
          g.error = { code: "E_DEPLOY_CHECK_FAILED", message: "health check failed", appId: bad.appId };
        }
        groups.set(g.id, g);
        return Response.json(g);
      }
      const gm = /^\/v1\/deployment-groups\/([^/]+)(\/rollback)?$/.exec(p);
      if (gm) {
        const g = groups.get(decodeURIComponent(gm[1]!));
        if (!g) return error(404, "E_NOT_FOUND");
        if (!gm[2]) return Response.json(g);
        if (g.status !== "active") return error(409, "E_CONFLICT");
        const back: StubGroup = { id: "grp" + ++n, status: "active", createdAt: Date.now(), items: [], before: {}, rollbackOf: g.id };
        for (const it of g.items) {
          const x = app(it.appId);
          back.before[it.appId] = x.active;
          const to = x.deployments.find((d) => d.id === g.before[it.appId]);
          if (to) {
            const dep: StubDeployment = { ...to, id: "d" + ++n, status: "active", createdAt: Date.now() };
            x.deployments.push(dep);
            activate(x, dep);
            back.items.push({ appId: it.appId, digest: dep.digest, deployment: dep.id, status: "active" });
          } else {
            for (const o of x.deployments) if (o.status === "active") o.status = "superseded";
            x.active = null;
          }
        }
        groups.set(back.id, back);
        return Response.json(back);
      }
      if (req.method === "DELETE") return new Response(null, { status: 204 });
      if (p === "/v1/host-scopes" || p === "/v1/host-api") {
        if (req.method === "PUT") hostSide.set(p, body);
        if (!hostSide.has(p)) return error(404, "E_NOT_FOUND");
        return Response.json(hostSide.get(p));
      }
      if (/^\/v1\/users\/[^/]+\/revoke$/.test(p)) return Response.json({ userId: p.split("/")[3], before: Date.now() });
      if (/^\/v1\/users\/[^/]+\/purge$/.test(p)) return Response.json({ userId: p.split("/")[3], apps: [] });
      if (p === "/v1/audit") return Response.json({ items: audit });
      return Response.json(body && typeof body === "object" ? body : {});
    },
  };
  return { fetcher: fetcher as unknown as Fetcher, calls, apps, audit, failing, missing, groups, refused, refusedOnce, tenants, jwks, gateway, last: (path: string | RegExp) => [...calls].reverse().find((c) => (typeof path === "string" ? c.path === path : path.test(c.path))) };
}
