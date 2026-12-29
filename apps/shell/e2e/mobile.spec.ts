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
