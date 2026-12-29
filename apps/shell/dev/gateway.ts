/*
 * Development only: a stand-in for the Rootstock gateway, for the backend of the example app. It trusts the mock
 * backend's tokens as they are (base64 JSON of what the app may do), so it checks nothing a real gateway checks.
 *   GET  /__dev/gateway/<tenant>/example.demo.web/hello   who is calling
 *   POST /__dev/gateway/<tenant>/example.demo.web/notify  needs app:bizsnap.platform:notify.send, else 403
 *                                                         BIZSNAP_PERMISSION_REQUIRED
 */
import type { Plugin } from "vite";

const NOTIFY = "app:bizsnap.platform:notify.send";

interface Claims {
  sub: string;
  azp: string | null;
  target: string;
  granted: string[];
}

export function devGateway(): Plugin {
  return {
    name: "bizsnap:dev-gateway",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /^\/__dev\/gateway\/[^/]+\/([^/]+)(\/[^?]*)/.exec(req.url ?? "");
        if (!m) return next();
        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(body));
        };
        let claims: Claims;
        try {
          claims = JSON.parse(Buffer.from((req.headers.authorization ?? "").replace(/^Bearer /, ""), "base64").toString("utf8")) as Claims;
        } catch {
          return send(401, { error: { code: "E_UNAUTHENTICATED", message: "no token" } });
        }
        if (claims.target !== m[1]) return send(401, { error: { code: "E_UNAUTHENTICATED", message: "the token is for " + claims.target } });
        if (m[1] !== "example.demo.web") return send(404, { error: { code: "E_NO_DEPLOYMENT", message: m[1] + " has no backend here" } });
        if (req.method === "GET" && m[2] === "/hello") return send(200, { app: m[1], azp: claims.azp, user: claims.sub, version: req.headers["graft-app-version"] ?? null });
        if (req.method === "POST" && m[2] === "/notify") {
          if (!claims.granted.includes(NOTIFY)) {
            return send(403, { error: { code: "BIZSNAP_PERMISSION_REQUIRED", message: "This needs permissions the user has not allowed yet", permissions: [NOTIFY] } });
          }
          return send(202, { sent: true });
        }
        send(404, { error: { code: "E_NOT_FOUND", message: "no route " + req.method + " " + m[2] } });
      });
    },
  };
}
