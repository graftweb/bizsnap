import { expect, type FrameLocator, type Page } from "@playwright/test";

export async function signIn(page: Page, login = "demo", password = "demo"): Promise<void> {
  await page.getByLabel(/用户名或邮箱|Username or email/).fill(login);
  await page.getByLabel(/^(密码|Password)$/).fill(password);
  await page.getByRole("button", { name: /登录|Sign in/ }).click();
  await expect(page.getByTestId("main")).toBeVisible();
}

/** The frame of the app bound in the main area. */
export function mainApp(page: Page): FrameLocator {
  return page.getByTestId("main").frameLocator("iframe");
}
