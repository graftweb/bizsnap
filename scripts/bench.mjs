#!/usr/bin/env node
/**
 * Times the requests the Shell makes when it starts, against a deployed or local host:
 *   node scripts/bench.mjs --url https://qa.bizsnap.top --login admin [--runs 10] [--tenant <id>]   (BENCH_PASSWORD in the environment)
 * Prints the median and p90 of each, and the time the Worker reports in Server-Timing when it does.
 */
const args = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = args.indexOf("--" + name);
  return i >= 0 ? args[i + 1] : dflt;
};
const base = (flag("url") ?? "http://localhost:8790").replace(/\/+$/, "");
const login = flag("login", "admin");
const password = process.env.BENCH_PASSWORD ?? (base.includes("localhost") ? "bizsnap-admin" : undefined);
const runs = Number(flag("runs", "10"));
const tenant = flag("tenant");
if (!password) {
  console.error("set BENCH_PASSWORD");
  process.exit(2);
}
const origin = new URL(base).origin;
const headers = { ...(tenant ? { "x-bizsnap-tenant": tenant } : {}) };

async function timed(path, init = {}) {
  const t0 = performance.now();
  const res = await fetch(base + path, { ...init, headers: { ...headers, ...init.headers } });
  const body = await res.text();
  const ms = performance.now() - t0;
  const st = /app;dur=([\d.]+)/.exec(res.headers.get("server-timing") ?? "");
  return { status: res.status, ms, server: st ? Number(st[1]) : undefined, body, res };
}

const r = await timed("/api/auth/login", { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ login, password }) });
if (r.status !== 200) {
  console.error("sign-in failed:", r.status, r.body.slice(0, 200));
  process.exit(1);
}
const cookie = /(?:__Host-)?bizsnap_session=[^;]+/.exec(r.res.headers.get("set-cookie") ?? "")[0];
const authed = { cookie };

const cases = [
  ["GET /api/health", () => timed("/api/health")],
  ["GET /api/auth/session (no cookie)", () => timed("/api/auth/session")],
  ["GET /api/auth/session", () => timed("/api/auth/session", { headers: authed })],
  ["GET /api/catalog", () => timed("/api/catalog", { headers: authed })],
  ["POST /api/rootstock-token", () => timed("/api/rootstock-token", { method: "POST", headers: { ...authed, origin, "content-type": "application/json" }, body: JSON.stringify({ target: "bizsnap.platform" }) })],
];

const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
const fmt = (n) => (n === undefined ? "    —" : n.toFixed(0).padStart(5));
console.log(`${base}, ${runs} runs each (ms)\n${"".padEnd(36)}  median    p90   server median`);
for (const [name, fn] of cases) {
  const ms = [];
  const server = [];
  for (let i = 0; i < runs; i++) {
    const x = await fn();
    if (x.status >= 500 || (x.status >= 400 && !name.includes("no cookie"))) {
      console.log(`${name.padEnd(36)}  ${x.status} ${x.body.slice(0, 120)}`);
      break;
    }
    ms.push(x.ms);
    if (x.server !== undefined) server.push(x.server);
  }
  if (ms.length) console.log(`${name.padEnd(36)}  ${fmt(pct(ms, 0.5))}  ${fmt(pct(ms, 0.9))}  ${fmt(server.length ? pct(server, 0.5) : undefined)}`);
}
await timed("/api/auth/logout", { method: "POST", headers: { ...authed, origin } });
