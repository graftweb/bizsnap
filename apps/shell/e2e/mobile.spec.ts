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
