import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { mainApp, signIn } from "../e2e/helpers";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const template = root + "templates/fullstack";
let file = "";
let next = "";
let first = "";

test.beforeAll(() => {
  // The fullstack template, built by npm run build, packed as the administrator would get it. The package gets a
  // version of its own each run, so that a stack kept from an earlier run takes it as an upgrade.
  if (!existsSync(template + "/apps/example.inventory.web.graft")) execFileSync("npm", ["run", "build", "-w", "@bizsnap/template-fullstack"], { cwd: root, stdio: "inherit" });
  const dir = mkdtempSync(join(tmpdir(), "bizsnap-e2e-"));
  for (const d of ["apps", "backends", "assets"]) if (existsSync(join(template, d))) cpSync(join(template, d), join(dir, d), { recursive: true });
  const manifest = JSON.parse(readFileSync(join(template, "bizsnap.json"), "utf8"));
  const stamp = Date.now();
  first = `0.2.${stamp}`;
  const pack = (version: string, name: string) => {
    writeFileSync(join(dir, "bizsnap.json"), JSON.stringify({ ...manifest, version }));
    execFileSync("node", [root + "packages/cli/dist/bin.js", "pack", dir, "-o", join(dir, name)], { cwd: root, stdio: "inherit" });
    return join(dir, name);
  };
  file = pack(first, "inventory.bizsnap");
  next = pack(`0.2.${stamp + 1}`, "inventory-next.bizsnap");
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

test("an administrator upgrades, and rolls back after confirming", async ({ page }) => {
  await page.goto("/");
  await signIn(page, "admin", "bizsnap-admin");
  await page.goto("/admin/packages");
  await page.getByTestId("package-file").setInputFiles(next);
  await expect(page.getByTestId("install-plan")).toBeVisible();
  await page.getByTestId("install-submit").click();
  await expect(page.getByTestId("install-job")).toHaveAttribute("data-status", "succeeded", { timeout: 120_000 });

  await page.goto("/admin/packages/example.inventory");
  await page.getByText(first, { exact: true }).locator("..").getByRole("button", { name: /回滚到此版本|Roll back to this version/ }).click();
  // Nothing starts before the administrator confirms.
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(first);
  await dialog.getByRole("button", { name: /回滚到此版本|Roll back to this version/ }).click();
  await expect(page.getByTestId("install-job")).toHaveAttribute("data-status", "succeeded", { timeout: 120_000 });
});
