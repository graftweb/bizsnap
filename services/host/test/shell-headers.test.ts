import { describe, expect, it } from "vitest";
import { runtimeSource, shellHeaders, withShellHeaders } from "../src/shell-headers.js";

describe("the Shell page's headers", () => {
  it("allows frames of the runtime origin and calls to the gateway, and nothing else outside the page's origin", () => {
    const h = shellHeaders({ rootstockUrl: "https://gw.example.com/base/", https: true });
    const csp = h["Content-Security-Policy"]!;
    expect(csp).toContain("frame-src https://*.graftrun.top");
    expect(csp).toContain("connect-src 'self' https://gw.example.com;");
    expect(csp).toContain("script-src 'self';");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(h["Strict-Transport-Security"]).toBeDefined();
    expect(h["Permissions-Policy"]).toContain('camera=("https://*.graftrun.top")');
    expect(h["Permissions-Policy"]).toContain("payment=()");
    expect(shellHeaders({ https: false })["Strict-Transport-Security"]).toBeUndefined();
  });

  it("turns the runtime origin template into a source", () => {
    expect(runtimeSource("https://{app}.run.example")).toBe("https://*.run.example");
    expect(runtimeSource("http://{app}.localhost:5180")).toBe("http://*.localhost:5180");
    expect(runtimeSource("https://apps.example.net")).toBe("https://apps.example.net");
  });

  it("only touches HTML", async () => {
    const html = withShellHeaders(new Response("<!doctype html>", { headers: { "content-type": "text/html; charset=utf-8" } }), { https: false });
    expect(html.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(await html.text()).toBe("<!doctype html>");
    const js = withShellHeaders(new Response("x", { headers: { "content-type": "text/javascript" } }), { https: false });
    expect(js.headers.get("content-security-policy")).toBeNull();
  });
});
