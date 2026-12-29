import { expect, test } from "@playwright/test";
import { mainApp, signIn } from "./helpers";

test("phones: bottom navigation, the drawer, and the app's title in the top bar", async ({ page }) => {
  await page.goto("/demo/items/3");
  await signIn(page);
  await expect(page.getByTestId("bottom-nav")).toBeVisible();
  await expect(page.getByTestId("sidebar")).toBeHidden();
  await expect(mainApp(page).getByTestId("title")).toHaveText("Item 3");
  await expect(page.getByTestId("mobile-title")).toHaveText("Item 3");
  await page.getByTestId("bottom-nav").getByRole("link", { name: /应用|Apps/ }).click();
  await expect(page).toHaveURL(/\/apps$/);
  await expect(page.getByTestId("mobile-title")).toHaveText(/^(应用|Apps)$/);
  // No keyboard on every visit.
  await expect(page.getByRole("textbox")).not.toBeFocused();
});

test("phones: the dashboard is one column, reordered with buttons in edit mode", async ({ page }) => {
  await page.goto("/");
  await signIn(page);
  const list = page.getByTestId("dashboard-list");
  await expect(list.getByTestId("widget-default-summary").frameLocator("iframe").getByTestId("widget-count")).toHaveText("3");
  await page.getByTestId("dashboard-edit").click();
  await page.getByTestId("dashboard-add").click();
  await page.getByTestId("add-example.demo/summary").click();
  const cards = list.locator("section");
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toHaveAttribute("data-testid", "widget-default-summary");
  await cards.nth(0).getByRole("button", { name: /下移|Move down/ }).click();
  await expect(cards.nth(1)).toHaveAttribute("data-testid", "widget-default-summary");
});

test("phones: the drawer closes after a navigation, favorites list the pinned shortcuts, the panel covers the screen", async ({ page }) => {
  await page.goto("/apps");
  await signIn(page);
  await page.getByTestId("favorites").click();
  await expect(page.getByTestId("favorites-sheet")).toContainText(/还没有固定|Nothing pinned/);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /固定到侧边栏|Pin to the sidebar/ }).first().click();
  await page.getByTestId("favorites").click();
  const sheet = page.getByTestId("favorites-sheet");
  await sheet.locator("[data-testid^=favorite-]").first().click();
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(/\/demo$/);

  await page.getByRole("button", { name: /菜单|Menu/ }).first().click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("link", { name: /^(仪表盘|Dashboard)$/ }).click();
  await expect(drawer).toBeHidden();
  await expect(page).toHaveURL(/\/$/);

  await page.goto("/demo/items/1");
  await mainApp(page).getByRole("button", { name: "Open item 3 in the panel" }).click();
  const panel = page.getByTestId("side-panel");
  await expect(panel.frameLocator("iframe").getByTestId("title")).toHaveText("Item 3");
  const box = await panel.boundingBox();
  expect(box?.width).toBe(page.viewportSize()!.width);
  await page.getByTestId("side-panel-close").click();
  await expect(panel).toBeHidden();
});
