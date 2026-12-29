import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("settings: the profile, density and text size, and the password", async ({ page }) => {
  await page.goto("/settings");
  await signIn(page);

  const profile = page.getByTestId("profile-form");
  await profile.getByLabel(/^(姓名|Name)$/).fill("Dora Demo");
  await profile.getByLabel(/^(时区|Time zone)$/).selectOption("Europe/Paris");
  await profile.getByRole("button", { name: /保存|Save/ }).click();
  await expect(page.getByTestId("user-menu")).toHaveAccessibleName("Dora Demo");
  await page.reload();
  await expect(page.getByTestId("user-menu")).toHaveAccessibleName("Dora Demo");
  await expect(page.getByTestId("profile-form").getByLabel(/^(时区|Time zone)$/)).toHaveValue("Europe/Paris");

  await page.getByTestId("density-compact").click();
  await page.getByTestId("font-scale-1.1").click();
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-density", "compact");
  await expect(html).toHaveAttribute("style", /--bs-font-scale: 1\.1/);

  const pw = page.getByTestId("password-form");
  await pw.getByLabel(/^(当前密码|Current password)$/).fill("wrong");
  await pw.getByLabel(/^(新密码|New password)$/).fill("a-new-password");
  await pw.getByLabel(/^(再次输入新密码|New password again)$/).fill("a-new-password");
  await pw.getByRole("button", { name: /修改密码|Change password/ }).click();
  await expect(pw.getByRole("alert")).toHaveText(/当前密码不正确|current password is wrong/);
  await pw.getByLabel(/^(当前密码|Current password)$/).fill("demo");
  await pw.getByRole("button", { name: /修改密码|Change password/ }).click();
  await expect(page.getByText(/密码已修改|Password changed/)).toBeVisible();
});

test("the tenant's brand colour reaches the Shell, with readable text on it", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("bizsnap.mock.brandColor", "#facc15"));
  await page.goto("/");
  await signIn(page);
  const html = page.locator("html");
  await expect(html).toHaveAttribute("style", /--primary: #facc15/);
  await expect(html).toHaveAttribute("style", /--primary-foreground: oklch\(0\.205 0 0\)/);
});
