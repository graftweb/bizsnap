import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { mainApp, signIn } from "../e2e/helpers";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const template = root + "templates/fullstack";
const file = template + "/example.inventory-0.1.0.bizsnap";

test.beforeAll(() => {
  // The fullstack template, built by npm run build, packed as the administrator would get it.
  if (!existsSync(template + "/apps/example.inventory.web.graft")) execFileSync("npm", ["run", "build", "-w", "@bizsnap/template-fullstack"], { cwd: root, stdio: "inherit" });
  execFileSync("node", [root + "packages/cli/dist/bin.js", "pack", template, "-o", file], { cwd: root, stdio: "inherit" });
});

test("an administrator installs a package and opens it in the Shell", async ({ page }) => {
  // scripts/dev.mjs created the tenant "dev" with this administrator.
  await page.goto("/");
  await signIn(page, "admin", "bizsnap-admin");

  await page.goto("/admin/packages");
  await page.getByTestId("package-file").setInputFiles(file);

  const plan = page.getByTestId("install-plan");
  await expect(plan).toBeVisible();
  await expect(plan).toContainText("example.inventory.web");
  await expect(plan).toContainText("app:bizsnap.platform:notify.send");
  await page.getByTestId("install-submit").click();

  const job = page.getByTestId("install-job");
  await expect(job).toHaveAttribute("data-status", "succeeded", { timeout: 120_000 });

  await job.getByRole("link", { name: /打开应用|Open the app/ }).click();
  await expect(page).toHaveURL(/\/inventory/);
  // The app's front end, synced into this browser from the catalog, talks to its backend on Rootstock.
  await expect(mainApp(page).locator("body")).toContainText(/库存|Inventory|Items/, { timeout: 60_000 });
});
