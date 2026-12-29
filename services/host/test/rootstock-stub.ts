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

const error = (status: number, code: string, message = code) => Response.json({ error: { code, message } }, { status });

export function createRootstockStub() {
  const calls: StubCall[] = [];
  /** Rootstock's published keys (GET /.well-known/jwks.json). */
  const jwks: { keys: unknown[] } = { keys: [] };
  /** Answers for app paths on the gateway (/<tenant>/<appId>/…), by "<appId> <path>". */
  const gateway = new Map<string, (req: Request) => Response | Promise<Response>>();
  const apps = new Map<string, StubApp>();
  /** App ids whose next deployments fail their smoke check. */
  const failing = new Set<string>();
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
          const d = body as { digest: string; expectedActive?: string | null };
          if (!x.packages.has(d.digest)) return error(404, "E_NOT_FOUND", "no such package");
          if (d.expectedActive !== undefined && d.expectedActive !== x.active) return error(409, "E_CONFLICT");
          const dep: StubDeployment = { id: "d" + ++n, appId: id, digest: d.digest, version: "x", schemaVersion: 1, status: failing.has(id) ? "failed" : "active", createdAt: Date.now() };
          if (failing.has(id)) dep.error = { code: "E_DEPLOY_CHECK_FAILED", message: "health check failed" };
          else {
            for (const o of x.deployments) if (o.status === "active") o.status = "superseded";
            x.active = dep.id;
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
      if (req.method === "DELETE") return new Response(null, { status: 204 });
      if (/^\/v1\/users\/[^/]+\/revoke$/.test(p)) return Response.json({ userId: p.split("/")[3], before: Date.now() });
      if (/^\/v1\/users\/[^/]+\/purge$/.test(p)) return Response.json({ userId: p.split("/")[3], apps: [] });
      if (p === "/v1/audit") return Response.json({ items: [] });
      return Response.json(body && typeof body === "object" ? body : {});
    },
  };
  return { fetcher: fetcher as unknown as Fetcher, calls, apps, failing, jwks, gateway, last: (path: string | RegExp) => [...calls].reverse().find((c) => (typeof path === "string" ? c.path === path : path.test(c.path))) };
}
