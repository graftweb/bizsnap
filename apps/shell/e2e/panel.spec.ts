import { expect, test } from "@playwright/test";
import { mainApp, signIn } from "./helpers";

test("an app opens a route in the side panel; it follows its own routes, survives a reload and closes", async ({ page }) => {
  await page.goto("/demo/items/1");
  await signIn(page);
  await mainApp(page).getByRole("button", { name: "Open item 3 in the panel" }).click();

  const panel = page.getByTestId("side-panel");
  const inPanel = panel.frameLocator("iframe");
  await expect(inPanel.getByTestId("title")).toHaveText("Item 3");
  await expect(page).toHaveURL(/\/demo\/items\/1\?panel=example\.demo\.web&panel\.route=%2Fitems%2F3$/);
  // The page under it stays where it was.
  await expect(mainApp(page).getByTestId("title")).toHaveText("Item 1");

  await inPanel.getByRole("link", { name: "Back to the list" }).click();
  await expect(inPanel.getByTestId("title")).toHaveText("Items");
  await expect(page).toHaveURL(/\/demo\/items\/1\?panel=example\.demo\.web$/);

  await page.reload();
  await expect(page.getByTestId("side-panel").frameLocator("iframe").getByTestId("title")).toHaveText("Items");
  await page.getByTestId("side-panel-close").click();
  await expect(page.getByTestId("side-panel")).toBeHidden();
  await expect(page).toHaveURL(/\/demo\/items\/1$/);

  // The app in the panel closes it itself.
  await mainApp(page).getByRole("button", { name: "Open item 3 in the panel" }).click();
  await page.getByTestId("side-panel").frameLocator("iframe").getByRole("button", { name: "Close the panel" }).click();
  await expect(page.getByTestId("side-panel")).toBeHidden();
});
