import { expect, test } from "@playwright/test";
import { mainApp, signIn } from "./helpers";

test("sign in, open a bound app, follow its routes with back and forward, reload a deep link", async ({ page }) => {
  await page.goto("/demo");
  await signIn(page);

  const app = mainApp(page);
  await expect(app.getByTestId("title")).toHaveText("Items");

  await app.getByRole("link", { name: "Item 2" }).click();
  await expect(app.getByTestId("title")).toHaveText("Item 2");
  await expect(page).toHaveURL(/\/demo\/items\/2$/);

  await page.goBack();
  await expect(page).toHaveURL(/\/demo$/);
  await expect(app.getByTestId("title")).toHaveText("Items");

  await page.goForward();
  await expect(page).toHaveURL(/\/demo\/items\/2$/);
  await expect(app.getByTestId("title")).toHaveText("Item 2");

  await page.reload();
  await expect(mainApp(page).getByTestId("title")).toHaveText("Item 2");
});

test("an app asks the Shell for a confirmation, a toast, a navigation and a permission", async ({ page }) => {
  await page.goto("/demo/items/1");
  await signIn(page);
  const app = mainApp(page);
  await expect(app.getByTestId("title")).toHaveText("Item 1");

  await app.getByRole("button", { name: "Confirm" }).click();
  const dialog = page.getByTestId("host-confirm");
  await expect(dialog).toContainText("Delete item 1?");
  await dialog.getByRole("button", { name: /确定|OK/ }).click();
  await expect(app.locator("#out")).toHaveText("true");

  await app.getByRole("button", { name: "Toast" }).click();
  await expect(page.getByText("Saved item 1")).toBeVisible();

  await app.getByRole("button", { name: "Ask permission" }).click();
  const perm = page.getByTestId("host-permission");
  await expect(perm).toContainText("app:bizsnap.platform:notify.send");
  await perm.getByRole("button", { name: /^(允许|Allow)$/ }).click();
  await expect(app.locator("#out")).toContainText('"granted":["app:bizsnap.platform:notify.send"]');
  // Allowed once: asked again, it is granted without a dialog.
  await app.getByRole("button", { name: "Ask permission" }).click();
  await expect(app.locator("#out")).toContainText('"granted":["app:bizsnap.platform:notify.send"]');
  await expect(perm).toBeHidden();

  await app.getByRole("button", { name: "Shell settings" }).click();
  await expect(page).toHaveURL(/\/settings$/);
});

test("an app written for any Graft host gets the Shell's dialogs and navigation", async ({ page }) => {
  await page.goto("/demo/items/1");
  await signIn(page);
  const app = mainApp(page);
  await expect(app.getByTestId("title")).toHaveText("Item 1");

  await app.getByRole("button", { name: "Rename (graft.ui)" }).click();
  const dialog = page.getByTestId("host-prompt");
  await expect(dialog).toContainText("Rename item 1");
  await dialog.getByRole("textbox").fill("Big item");
  await dialog.getByRole("button", { name: /确定|OK/ }).click();
  await expect(app.locator("#out")).toHaveText('"Big item"');

  await app.getByRole("button", { name: "Settings (navigateHost)" }).click();
  await expect(page).toHaveURL(/\/settings$/);
});

test("the theme reaches the app, and a shortcut pinned on the Apps screen appears in the sidebar", async ({ page }) => {
  await page.goto("/apps");
  await signIn(page);
  await page.getByTestId("pin-example.demo/item-2").click();
  await expect(page.getByTestId("pinned-example.demo/item-2")).toBeVisible();
  await page.getByTestId("pinned-example.demo/item-2").click();
  await expect(mainApp(page).getByTestId("title")).toHaveText("Item 2");

  await page.getByTestId("user-menu").click();
  await page.getByRole("menuitemradio", { name: /暗色|Dark/ }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(mainApp(page).locator("html")).toHaveClass(/dark/);
});

test("the Shell's contracts are in the host's capability description, and app frames cannot leave their sandbox", async ({ page }) => {
  await page.goto("/demo");
  await signIn(page);
  await expect(mainApp(page).getByTestId("title")).toHaveText("Items");
  const md = await page.evaluate(() => (globalThis as unknown as { __GRAFT__: { describeForAI(): string } }).__GRAFT__.describeForAI());
  for (const ns of ["bizsnap.user", "bizsnap.nav", "bizsnap.ui", "bizsnap.perm", "bizsnap.notify", "bizsnap.audit", "bizsnap.widget"]) expect(md).toContain(ns);
  expect(md).toContain("export interface NavOptions");

  const frame = page.getByTestId("main").locator("iframe");
  const sandbox = (await frame.getAttribute("sandbox")) ?? "";
  expect(sandbox.split(" ")).toEqual(expect.arrayContaining(["allow-scripts", "allow-same-origin"]));
  expect(sandbox).not.toContain("allow-top-navigation");
  expect(await frame.getAttribute("referrerpolicy")).toBe("no-referrer");
  // Another origin than the Shell's: its document cannot reach the Shell's cookies or DOM.
  const src = new URL((await frame.getAttribute("src"))!);
  expect(src.origin).not.toBe(new URL(page.url()).origin);
});
