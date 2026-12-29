import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";

const widget = (page: Page, placement: string) => page.getByTestId("widget-" + placement);
const frameOf = (page: Page, placement: string) => widget(page, placement).frameLocator("iframe");

test("the dashboard shows the default widget; edit mode adds, moves and resizes widgets, and keeps them", async ({ page }) => {
  await page.goto("/");
  await signIn(page);
  await expect(frameOf(page, "default-summary").getByTestId("widget-count")).toHaveText("3");

  await page.getByTestId("dashboard-edit").click();
  await page.getByTestId("dashboard-add").click();
  await page.getByTestId("widget-library").getByTestId("add-example.demo/summary").click();
  const grid = page.getByTestId("dashboard-grid");
  const cells = grid.locator("[data-x]");
  await expect(cells).toHaveCount(2);
  // The new one goes to the first free place: right of the default one.
  const added = cells.nth(1);
  await expect(added).toHaveAttribute("data-x", "4");

  await added.getByTestId("widget-move").focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(added).toHaveAttribute("data-x", "6");
  await added.getByTestId("widget-resize").focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expect(added).toHaveAttribute("data-w", "5");
  await expect(added).toHaveAttribute("data-h", "4");
  await page.getByTestId("dashboard-done").click();

  await page.reload();
  await expect(grid.locator("[data-x]")).toHaveCount(2);
  await expect(grid.locator("[data-x]").nth(1)).toHaveAttribute("data-x", "6");
  await expect(grid.locator("[data-x]").nth(1)).toHaveAttribute("data-w", "5");
});

test("edit mode keeps the empty state when the last widget goes; its add button opens the library", async ({ page }) => {
  await page.goto("/");
  await signIn(page);
  await expect(frameOf(page, "default-summary").getByTestId("widget-count")).toHaveText("3");
  await page.getByTestId("dashboard-edit").click();
  await widget(page, "default-summary").getByTestId("widget-remove").click();
  await expect(page.getByText(/^(仪表盘上还没有小部件|No widgets on the dashboard yet)$/)).toBeVisible();
  await page.getByTestId("main").getByRole("button", { name: /^(添加小部件|Add widget)$/ }).last().click();
  await page.getByTestId("widget-library").getByTestId("add-example.demo/summary").click();
  await expect(page.getByTestId("dashboard-grid").locator("[data-x]")).toHaveCount(1);
});

test("a widget's settings form comes from its schema; the widget shows them and sets its badge", async ({ page }) => {
  await page.goto("/");
  await signIn(page);
  const card = widget(page, "default-summary");
  await expect(frameOf(page, "default-summary").getByTestId("widget-count")).toHaveText("3");
  await card.getByTestId("widget-menu").click();
  await page.getByRole("menuitem", { name: /设置|Settings/ }).click();

  const form = page.getByTestId("widget-settings");
  await form.getByLabel("Label", { exact: true }).fill("Open deals");
  await form.getByLabel("Count", { exact: true }).fill("120");
  await form.getByRole("button", { name: /保存|Save/ }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  await form.getByLabel("Count", { exact: true }).fill("7");
  await form.getByRole("checkbox", { name: "Show the count as a badge" }).click();
  await form.getByRole("button", { name: /保存|Save/ }).click();
  await expect(form).toBeHidden();

  await expect(frameOf(page, "default-summary").getByTestId("widget-label")).toHaveText("Open deals");
  await expect(frameOf(page, "default-summary").getByTestId("widget-count")).toHaveText("7");
  await expect(card.getByTestId("widget-badge")).toHaveText("7");
});

test("pinned shortcuts are reordered with the keyboard and unpinned from the sidebar", async ({ page }) => {
  await page.goto("/apps");
  await signIn(page);
  // Pinning one turns its button into "Unpin": the first "Pin" is the next shortcut.
  const pin = page.getByRole("button", { name: /固定到侧边栏|Pin to the sidebar/ });
  await pin.first().click();
  await pin.first().click();
  const sidebar = page.getByTestId("sidebar");
  const pinned = sidebar.locator("[data-testid^=pinned-]");
  await expect(pinned).toHaveCount(2);
  const first = await pinned.nth(0).getAttribute("data-testid");
  await pinned.nth(0).focus();
  await page.keyboard.press("Alt+Shift+ArrowDown");
  await expect(pinned.nth(1)).toHaveAttribute("data-testid", first!);
  // Dragged onto the top half of the other one: back in front of it.
  await pinned.nth(1).dragTo(pinned.nth(0), { targetPosition: { x: 20, y: 4 } });
  await expect(pinned.nth(0)).toHaveAttribute("data-testid", first!);

  await pinned.nth(0).hover();
  await sidebar.getByTestId(first!.replace("pinned-", "unpin-")).click();
  await expect(pinned).toHaveCount(1);
  await page.reload();
  await expect(page.getByTestId("sidebar").locator("[data-testid^=pinned-]")).toHaveCount(1);
});
