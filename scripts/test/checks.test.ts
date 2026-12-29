import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { readOnlyChecks, waitForBuild } from "../deploy/checks.mjs";

const servers: Server[] = [];
async function serve(handler: (path: string) => { type: string; body: string }): Promise<string> {
  const s = createServer((req, res) => {
    const r = handler(req.url ?? "/");
    res.writeHead(200, { "content-type": r.type }).end(r.body);
  });
  servers.push(s);
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  return "http://127.0.0.1:" + (s.address() as { port: number }).port;
}
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

const shell = { type: "text/html", body: "<!doctype html><title>BizSnap</title>" };
const host = () => serve((p) => (p === "/api/health" ? { type: "application/json", body: '{"ok":true}' } : shell));

describe("read-only checks", () => {
  it("finds a gateway URL that serves the Shell", async () => {
    const opsUrl = await host();
    const lines: string[] = [];
    expect(await readOnlyChecks({ opsUrl, tenantUrl: () => opsUrl, rootstockUrl: opsUrl, waitMs: 0 }, (l: string) => lines.push(l))).toBe(false);
    expect(lines.at(-1)).toMatch(/the Rootstock gateway: .* answers with a web page, not Rootstock: .*add the Worker route .*\/\* to the Rootstock Worker/);
  });

  it("passes a gateway that answers as Rootstock", async () => {
    const opsUrl = await host();
    const rootstockUrl = await serve(() => ({ type: "application/json", body: '{"rootstock":1}' }));
    const lines: string[] = [];
    expect(await readOnlyChecks({ opsUrl, tenantUrl: () => opsUrl, rootstockUrl: rootstockUrl + "/", waitMs: 0 }, (l: string) => lines.push(l))).toBe(true);
    expect(lines.some((l) => l.includes("✓ the Rootstock gateway"))).toBe(true);
  });

  it("waits until the new build answers several times in a row", async () => {
    // The previous version still answers now and then right after a deployment.
    const answers = ["old", "new", "old", "new", "new", "new"];
    let n = 0;
    const opsUrl = await serve(() => ({ type: "application/json", body: JSON.stringify({ ok: true, build: answers[Math.min(n++, answers.length - 1)] }) }));
    await waitForBuild(opsUrl, "new", { times: 3, intervalMs: 0 });
    expect(n).toBe(6);
    await expect(waitForBuild(opsUrl, "newer", { waitMs: 0, intervalMs: 0 })).rejects.toThrow(/does not answer yet: still new/);
  });
});
