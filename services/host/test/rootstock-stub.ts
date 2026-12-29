/** A stand-in for the Rootstock gateway: records every call and answers what the host needs. */
export interface StubCall {
  method: string;
  path: string;
  body: unknown;
}

export function decodeJwt(token: string): Record<string, unknown> {
  const part = token.split(".")[1]!;
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

export function createRootstockStub() {
  const calls: StubCall[] = [];
  let n = 0;
  const fetcher = {
    async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      const req = new Request(input, init);
      const url = new URL(req.url);
      const text = req.method === "GET" || req.method === "HEAD" ? "" : await req.text();
      let body: unknown = text;
      if ((req.headers.get("content-type") ?? "").includes("json") && text) body = JSON.parse(text);
      if ((req.headers.get("content-type") ?? "").includes("x-www-form-urlencoded")) body = Object.fromEntries(new URLSearchParams(text));
      calls.push({ method: req.method, path: url.pathname, body });
      const p = url.pathname;
      if (p === "/v1/token") {
        const form = body as Record<string, string>;
        const assertion = decodeJwt(form.subject_token!);
        return Response.json({ access_token: "tok-" + ++n, issued_token_type: "urn:ietf:params:oauth:token-type:access_token", token_type: "Bearer", expires_in: 120, scope: String(assertion.scope) });
      }
      if (req.method === "DELETE") return new Response(null, { status: 204 });
      if (/^\/v1\/users\/[^/]+\/revoke$/.test(p)) return Response.json({ userId: p.split("/")[3], before: Date.now() });
      if (/^\/v1\/users\/[^/]+\/purge$/.test(p)) return Response.json({ userId: p.split("/")[3], apps: [] });
      if (p === "/v1/audit") return Response.json({ items: [] });
      return Response.json(body && typeof body === "object" ? body : {});
    },
  };
  return { fetcher: fetcher as unknown as Fetcher, calls, last: (path: string | RegExp) => [...calls].reverse().find((c) => (typeof path === "string" ? c.path === path : path.test(c.path))) };
}
