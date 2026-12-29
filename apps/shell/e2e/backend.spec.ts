import { expect, test } from "@playwright/test";
import { mainApp, signIn } from "./helpers";

test("an app calls its backend through the Shell, which asks for the permission the backend needs", async ({ page }) => {
  await page.goto("/demo/items/1");
  await signIn(page);
  const app = mainApp(page);
  const out = app.locator("#out");

  await app.getByRole("button", { name: "Call backend" }).click();
  await expect(out).toContainText('"status":200');
  await expect(out).toContainText('"azp":"example.demo.web"');
  await expect(out).toContainText('"user":"u-demo"');

  // The backend answers 403 BIZSNAP_PERMISSION_REQUIRED; the Shell asks, then sends the request again.
  await app.getByRole("button", { name: "Notify me" }).click();
  const perm = page.getByTestId("host-permission");
  await expect(perm).toContainText("app:bizsnap.platform:notify.send");
  // Enter on open refuses once, not for good.
  await expect(perm.getByRole("button", { name: /^(拒绝|Deny)$/ })).toBeFocused();
  await perm.getByRole("button", { name: /^(允许|Allow)$/ }).click();
  await expect(out).toContainText('"status":202');
  await expect(out).toContainText('"sent":true');
});

test("a refused permission passes the backend's 403 on to the app", async ({ page }) => {
  await page.goto("/demo/items/1");
  await signIn(page);
  const app = mainApp(page);
  await app.getByRole("button", { name: "Notify me" }).click();
  await page.getByTestId("host-permission").getByRole("button", { name: /^(拒绝|Deny)$/ }).click();
  await expect(app.locator("#out")).toContainText('"status":403');
  await expect(app.locator("#out")).toContainText("BIZSNAP_PERMISSION_REQUIRED");
});

test("a pushed notification shows as a toast and in the notification menu, and leads to its path", async ({ page }) => {
  await page.goto("/");
  await signIn(page);
  await page.evaluate(() =>
    (globalThis as unknown as { __bizsnapMock: { push(e: unknown): void } }).__bizsnapMock.push({
      type: "notification",
      data: { id: "n1", title: "Item 2 changed", body: "Someone edited it", path: "/demo/items/2", appId: "example.demo.web", createdAt: "2026-01-01T00:00:00Z" },
    }),
  );
  await expect(page.getByText("Item 2 changed").first()).toBeVisible();
  await expect(page.getByTestId("unread")).toHaveText("1");
  await page.getByTestId("notifications").click();
  await expect(page.getByRole("heading", { name: /^(通知|Notifications)$/ })).toBeVisible();
  await page.getByTestId("notification").click();
  await expect(page).toHaveURL(/\/demo\/items\/2$/);
  await expect(mainApp(page).getByTestId("title")).toHaveText("Item 2");
  await expect(page.getByTestId("unread")).toBeHidden();

  // The inbox keeps it, read, until the user deletes it.
  await page.reload();
  await page.getByTestId("notifications").click();
  await expect(page.getByTestId("notification")).toHaveAttribute("data-read", "true");
  await page.getByTestId("notification").hover();
  await page.getByTestId("notification-delete").click();
  await expect(page.getByTestId("notification")).toHaveCount(0);
});

test("a user who must change their password does that first, then signs in again", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel(/用户名或邮箱|Username or email/).fill("newbie");
  await page.getByLabel(/^(密码|Password)$/).fill("newbie");
  await page.getByRole("button", { name: /登录|Sign in/ }).click();
  await page.getByLabel(/当前密码|Current password/).fill("newbie");
  await page.getByLabel(/^(新密码|New password)$/).fill("short");
  await page.getByLabel(/再次输入新密码|New password again/).fill("short");
  await page.getByRole("button", { name: /保存|Save/ }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByLabel(/^(新密码|New password)$/).fill("a-long-new-password");
  await page.getByLabel(/再次输入新密码|New password again/).fill("a-long-new-password");
  await page.getByRole("button", { name: /保存|Save/ }).click();
  await expect(page.getByRole("status")).toContainText(/密码已修改|Password changed/);
  await signIn(page, "newbie", "newbie");
});
