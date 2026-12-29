import { expect, test } from "@playwright/test";
import { mainApp, signIn } from "./helpers";

test("the command palette finds shortcuts and pages, from the keyboard or the search box", async ({ page }) => {
  await page.goto("/");
  await signIn(page);
  await page.keyboard.press("Control+k");
  const palette = page.getByTestId("palette");
  await expect(palette).toBeVisible();
  await page.keyboard.type("item 2");
  await expect(palette.getByTestId("palette-item")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  await expect(page).toHaveURL(/\/demo\/items\/2$/);
  await expect(mainApp(page).getByTestId("title")).toHaveText("Item 2");

  await page.getByTestId("search").click();
  await page.keyboard.type("设置");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/settings$/);

  await page.keyboard.press("Control+k");
  await page.keyboard.type("nothing like this");
  await expect(page.getByTestId("palette")).toContainText(/没有找到|Nothing matches/);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("palette")).toBeHidden();
});

test("offline, and the backend out of reach: a banner while it lasts, then the Shell catches up", async ({ page, context }) => {
  await page.goto("/");
  await signIn(page);
  await context.setOffline(true);
  await expect(page.getByTestId("connection-banner")).toHaveAttribute("data-state", "offline");
  await context.setOffline(false);
  await expect(page.getByTestId("connection-banner")).toBeHidden();

  const push = (connected: boolean) =>
    page.evaluate((c) => (globalThis as unknown as { __bizsnapMock: { push(e: unknown): void } }).__bizsnapMock.push({ type: "connection", data: { connected: c } }), connected);
  // A moment without the stream (the server ends one every few minutes) shows nothing.
  await push(false);
  await push(true);
  await page.waitForTimeout(3500);
  await expect(page.getByTestId("connection-banner")).toBeHidden();
  await push(false);
  await expect(page.getByTestId("connection-banner")).toHaveAttribute("data-state", "unreachable", { timeout: 6000 });
  await push(true);
  await expect(page.getByTestId("connection-banner")).toBeHidden();
  await expect(page.getByText(/已重新连接|Connected again/)).toBeVisible();
});

test("a catalog that cannot be read at start: the error, and a retry that works", async ({ page }) => {
  await page.route("**/__dev/catalog.json", (r) => r.abort());
  await page.goto("/");
  await signIn(page).catch(() => undefined);
  await expect(page.getByTestId("splash-error")).toBeVisible();
  await page.unroute("**/__dev/catalog.json");
  await page.getByRole("button", { name: /重试|Retry/ }).click();
  await expect(page.getByTestId("main")).toBeVisible();
});
