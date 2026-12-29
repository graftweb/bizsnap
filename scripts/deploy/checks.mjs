/* HTTP helpers and the read-only checks of a deployed host Worker. */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** fetch, with the response body parsed when it is JSON. */
export async function request(url, init = {}) {
  const res = await fetch(url, { redirect: "manual", ...init });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  return { status: res.status, headers: res.headers, text, json };
}

export function describe(r) {
  const e = r.json?.error;
  return e ? `${r.status} ${e.code}: ${e.message}` : `${r.status} ${r.text.slice(0, 200)}`;
}

/** Runs the steps in order and prints each; returns false after the first failure. */
export async function steps(list, log = console.log) {
  for (const [name, fn] of list) {
    const started = Date.now();
    try {
      const note = await fn();
      log(`  ✓ ${name}${note ? " — " + note : ""} (${Date.now() - started} ms)`);
    } catch (e) {
      log(`  ✗ ${name}: ${e.message ?? e}`);
      return false;
    }
  }
  return true;
}

/**
 * The checks that change nothing: the Worker answers, its D1, R2 and Rootstock work, the Shell is served, and every
 * tenant runs the bundled platform app and resolves to its catalog. Without the operator key only the first two.
 */
export async function readOnlyChecks({ opsUrl, tenantUrl, operatorKey, rootstockUrl, tenantHeader = false, waitMs = 30_000 }, log = console.log) {
  const op = { authorization: "Bearer " + operatorKey };
  const list = [
    [
      "GET /api/health",
      async () => {
        // A new deployment can take a few seconds to reach every location.
        const until = Date.now() + waitMs;
        for (;;) {
          const r = await request(opsUrl + "/api/health").catch((e) => ({ status: 0, text: String(e.cause?.message ?? e.message), json: undefined }));
          if (r.status === 200 && r.json?.ok === true) return;
          if (Date.now() > until) throw new Error(describe(r));
          await sleep(2000);
        }
      },
    ],
    [
      "the Shell",
      async () => {
        const r = await request(opsUrl + "/");
        if (r.status !== 200 || !/text\/html/.test(r.headers.get("content-type") ?? "")) throw new Error(describe(r));
      },
    ],
  ];
  if (rootstockUrl) {
    list.push([
      "the Rootstock gateway",
      async () => {
        // Under the base domain, the host's wildcard route also matches the gateway's name, and a route wins over its
        // Custom Domain: the gateway's URL then serves the Shell.
        const r = await request(rootstockUrl.replace(/\/+$/, "") + "/");
        if (r.json && "rootstock" in r.json) return;
        const host = new URL(rootstockUrl).host;
        if (/text\/html/.test(r.headers.get("content-type") ?? "")) throw new Error(`${host} answers with a web page, not Rootstock: a route of the host covers it; add the Worker route ${host}/* to the Rootstock Worker (DEPLOY.md §10)`);
        throw new Error(describe(r));
      },
    ]);
  }
  if (operatorKey) {
    list.push(
      [
        "GET /api/operator/health",
        async () => {
          // Right after a deployment the Rootstock binding can answer 404 for a few seconds.
          const until = Date.now() + waitMs;
          for (;;) {
            const r = await request(opsUrl + "/api/operator/health", { headers: op });
            if (r.status === 200) return "Rootstock via " + r.json.rootstockVia;
            if (r.status !== 503 || Date.now() > until) throw new Error(r.json?.checks ? JSON.stringify(r.json.checks) : describe(r));
            await sleep(2500);
          }
        },
      ],
      [
        "tenants: platform app and catalog",
        async () => {
          const tenants = [];
          let cursor;
          do {
            const r = await request(opsUrl + "/api/operator/tenants?limit=200" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""), { headers: op });
            if (r.status !== 200) throw new Error(describe(r));
            tenants.push(...r.json.items.map((t) => t.id));
            cursor = r.json.cursor;
          } while (cursor);
          const stale = [];
          for (const t of tenants) {
            const p = await request(`${opsUrl}/api/operator/tenants/${t}/platform`, { headers: op });
            if (p.status !== 200) throw new Error(`${t}: platform: ${describe(p)}`);
            if (!p.json.upToDate) stale.push(t);
            // Without a session the catalog answers 401: the tenant resolves, and the API behind it runs.
            const c = await request(tenantUrl(t) + "/api/catalog", { headers: tenantHeader ? { "x-bizsnap-tenant": t } : {} });
            if (c.status !== 401) throw new Error(`${t}: catalog: ${describe(c)}`);
          }
          if (stale.length) throw new Error("the platform app is not the bundled one for: " + stale.join(", "));
          return tenants.length + " tenant(s)";
        },
      ],
    );
  } else log("  (no OPERATOR_KEY in the environment: the operator checks are skipped)");
  return steps(list, log);
}
