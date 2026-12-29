import { expect, test, type Page } from "@playwright/test";
import { shellHeaders } from "../../../services/host/src/shell-headers";
import { packageFile, packAll } from "../dev/packages-plugin";
import { signIn } from "../e2e/helpers";

// While the runtime origin sets an app up, its frame may be swapped for a new one: the last is the app.
const mainApp = (page: Page) => page.getByTestId("main").locator("iframe").last().contentFrame();

const SHELL_ORIGIN = "http://localhost:5181";

/** The page as the host backend serves it, and the dev catalog the in-browser backend reads. */
async function serve(page: Page): Promise<string[]> {
  const violations: string[] = [];
  await page.exposeFunction("__cspViolation", (v: string) => violations.push(v));
  await page.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (e) =>
      (globalThis as unknown as { __cspViolation(v: string): void }).__cspViolation(e.violatedDirective + " " + e.blockedURI),
    ),
  );
  const packed = await packAll();
  // Only the Shell's origin: routing the runtime origin's requests too would take them from its service worker.
  await page.route(SHELL_ORIGIN + "/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/__dev/catalog.json") return route.fulfill({ json: packed.catalog });
    const m = /^\/__dev\/packages\/([^/]+)$/.exec(url.pathname);
    if (m) return route.fulfill({ body: Buffer.from(packed.files.get(decodeURIComponent(m[1]!))!), contentType: "application/zip" });
    if (url.pathname.startsWith("/__dev/files/")) {
      const bytes = await packageFile(url.pathname);
      return bytes ? route.fulfill({ body: Buffer.from(bytes), contentType: "application/json" }) : route.fulfill({ status: 404 });
    }
    if (route.request().resourceType() !== "document") return route.continue();
    const res = await route.fetch();
    return route.fulfill({ response: res, headers: { ...res.headers(), ...lower(shellHeaders({ rootstockUrl: "http://localhost:8787", https: false })) } });
  });
  return violations;
}

const lower = (h: Record<string, string>) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v]));

test("the production Shell runs its apps on the public runtime origin, within its page's CSP", async ({ page }) => {
  const violations = await serve(page);
  await page.goto("/demo/items/1");
  await signIn(page);
  const app = mainApp(page);
  await expect(app.getByTestId("title")).toHaveText("Item 1", { timeout: 30_000 });
  const src = new URL((await page.getByTestId("main").locator("iframe").getAttribute("src"))!);
  expect(src.hostname.endsWith(".graftrun.top")).toBe(true);

  // A Shell contract round trip, and a widget on the dashboard.
  await app.getByRole("button", { name: "Toast" }).click();
  await expect(page.getByText("Saved item 1")).toBeVisible();
  await page.goto("/");
  await expect(page.getByTestId("widget-default-summary").locator("iframe").last().contentFrame().getByTestId("widget-count")).toHaveText("3", { timeout: 30_000 });

  expect(violations).toEqual([]);
});

test("the page refuses what its CSP does not allow", async ({ page }) => {
  const violations = await serve(page);
  await page.goto("/");
  await signIn(page);
  await page.evaluate(() => {
    const s = document.createElement("script");
    s.textContent = "window.__injected = true";
    document.head.append(s);
    const f = document.createElement("iframe");
    f.src = "https://example.com/";
    document.body.append(f);
  });
  await expect.poll(() => violations.length).toBeGreaterThanOrEqual(2);
  expect(await page.evaluate(() => (globalThis as { __injected?: boolean }).__injected)).toBeUndefined();
  expect(violations.some((v) => v.startsWith("script-src"))).toBe(true);
  expect(violations.some((v) => v.startsWith("frame-src"))).toBe(true);
});
