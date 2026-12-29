import { expect, test, type Page } from "@playwright/test";
import { signIn } from "../e2e/helpers";

async function open(page: Page, section: string) {
  await page.goto("/admin/" + section);
  await expect(page.getByRole("heading", { name: /^(管理|Administration)$/ })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await signIn(page, "admin", "bizsnap-admin");
});

test("organization, roles and users", async ({ page }) => {
  const unit = "Sales " + Date.now();
  await open(page, "org");
  await page.getByRole("button", { name: /新建组织|New unit/ }).click();
  await page.getByLabel(/^(名称|Name)$/).fill(unit);
  await page.getByRole("button", { name: /^(保存|Save)$/ }).click();
  await expect(page.getByText(unit)).toBeVisible();

  const role = "e2e" + Date.now();
  await open(page, "roles");
  await page.getByRole("button", { name: /新建角色|New role/ }).click();
  await page.getByLabel(/角色 ID|Role id/).fill(role);
  await page.getByLabel(/^(名称|Name)$/).fill("E2E role");
  await page.getByLabel(/其他权限|Other permissions/).fill("app:example.inventory.web:stock.read");
  await page.getByRole("button", { name: /^(保存|Save)$/ }).click();
  await expect(page.getByTestId("role-" + role)).toContainText("app:example.inventory.web:stock.read");

  const login = "user" + Date.now();
  await open(page, "users");
  await page.getByRole("button", { name: /新建用户|New user/ }).click();
  await page.getByLabel(/^(用户名|Login)$/).fill(login);
  await page.getByLabel(/^(姓名|Name)$/).fill("E2E User");
  await page.getByLabel(/初始密码|First password/).fill("temporary-pass-1");
  await page.getByRole("dialog").getByText(role).click();
  await page.getByRole("dialog").getByText(unit).click();
  await page.getByRole("button", { name: /^(保存|Save)$/ }).click();
  const row = page.getByRole("row", { name: new RegExp(login) });
  await expect(row).toContainText(role);
  await expect(row).toContainText(/待改密码|Must change password/);
});

test("audit, tenant, defaults and diagnostics", async ({ page }) => {
  await open(page, "audit");
  await expect(page.getByRole("cell", { name: "session.login" }).first()).toBeVisible();

  await open(page, "tenant");
  await page.getByLabel(/租户名称|Tenant name/).fill("BizSnap Dev");
  await page.getByRole("button", { name: /^(保存|Save)$/ }).click();
  await expect(page.getByText(/已保存|Saved/).first()).toBeVisible();

  await open(page, "defaults");
  await page.getByRole("button", { name: /以我当前的设置发布|Publish my current settings/ }).first().click();
  await expect(page.getByText(/所有人|Everyone/).nth(1)).toBeVisible();

  await open(page, "diagnostics");
  await page.getByLabel(/^(应用|App)$/).selectOption("bizsnap.platform");
  await expect(page.getByText("active").first()).toBeVisible();
  // Usage is a table of the app's resources, not raw JSON.
  await expect(page.getByRole("columnheader", { name: /资源|Resource/ })).toBeVisible();
});
