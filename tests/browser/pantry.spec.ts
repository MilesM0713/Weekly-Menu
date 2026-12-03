import { test, expect } from "@playwright/test";
test("食材入库、消耗、关联制作和原批次恢复", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await page.goto("/#/pantry");
  await expect(page.getByText("食材库还是空的")).toBeVisible();
  await page
    .getByRole("button", { name: "新增食材", exact: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog").last();
  await dialog.getByLabel("食材名称").fill("鸡蛋");
  await dialog.getByLabel("默认单位", { exact: true }).fill("个");
  await dialog.getByLabel("初始库存").fill("8");
  await dialog
    .getByLabel("食材照片")
    .setInputFiles("public/images/kitchen.webp");
  await dialog.getByRole("button", { name: "保存食材" }).click();
  const card = page.locator(".recipe-open");
  await expect(card).toContainText("8 个");
  await expect
    .poll(() =>
      card.locator("img").evaluate((i: HTMLImageElement) => i.naturalWidth),
    )
    .toBeGreaterThan(0);
  await card.click();
  await dialog.getByRole("button", { name: "手动消耗", exact: true }).click();
  await dialog.getByLabel("本次数量").fill("2");
  await dialog.getByRole("button", { name: "确认手动消耗" }).click();
  await expect(dialog).toContainText("6 个");
  await dialog.getByRole("button", { name: "关闭" }).click();
  await page
    .getByRole("button", { name: "新建菜谱", exact: true })
    .first()
    .click();
  await dialog.getByLabel("菜品名称").fill("煎蛋");
  await dialog.getByLabel("食材及用量").fill("鸡蛋｜2 个");
  await dialog.getByRole("button", { name: "保存菜谱" }).click();
  await page.getByRole("link", { name: "菜谱库", exact: true }).click();
  await page.locator(".recipe-open").click();
  await dialog.getByRole("button", { name: "关联库存食材" }).click();
  await dialog.getByLabel("原食材文本").selectOption("0");
  await dialog.getByLabel("所需数量").fill("2");
  await dialog.getByRole("button", { name: "保存关联" }).click();
  await expect(dialog).toContainText("食材充足");
  await dialog.getByRole("button", { name: "记录制作一次" }).click();
  await dialog.getByRole("button", { name: "记录制作并扣减食材" }).click();
  await expect(dialog).toContainText("累计制作 1 次");
  await dialog.getByRole("button", { name: "关闭" }).click();
  await page.getByRole("link", { name: "食材库", exact: true }).click();
  await expect(card).toContainText("4 个");
  await page.getByRole("link", { name: "制作记录与统计" }).click();
  await page.getByRole("button", { name: "删除记录煎蛋" }).click();
  await page.getByRole("link", { name: "食材库", exact: true }).click();
  await expect(card).toContainText("6 个");
  await card.click();
  await dialog.getByRole("button", { name: "编辑", exact: true }).click();
  await dialog.getByLabel("食材名称").fill("土鸡蛋");
  await dialog.getByRole("button", { name: "保存食材" }).click();
  await expect(dialog).toHaveAttribute("aria-label", "土鸡蛋");
  await dialog.getByRole("button", { name: "删除食材" }).click();
  await expect(card).toHaveCount(0);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/dark/);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("采购勾选、确认入库、到期提醒及丢弃", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await page.goto("/#/pantry");
  await page
    .getByRole("button", { name: "新增食材", exact: true })
    .first()
    .click();
  const d = page.getByRole("dialog").last();
  await d.getByLabel("食材名称").fill("牛奶");
  await d.getByLabel("默认单位", { exact: true }).fill("瓶");
  await d.getByRole("button", { name: "保存食材" }).click();
  await page.locator(".recipe-open").click();
  await d.getByRole("button", { name: "加入买菜清单" }).click();
  await d.getByRole("button", { name: "关闭", exact: true }).click();
  await page.getByRole("link", { name: "每周计划" }).click();
  await page.getByRole("button", { name: "库存检查与买菜清单" }).click();
  await d.getByRole("checkbox").click();
  await d.getByRole("button", { name: "关闭", exact: true }).click();
  await page.getByRole("link", { name: "食材库" }).click();
  await expect(page.locator(".recipe-open")).toContainText("0 瓶");
  await page.getByRole("link", { name: "每周计划" }).click();
  await page.getByRole("button", { name: "库存检查与买菜清单" }).click();
  await d.getByRole("button", { name: "确认入库" }).click();
  await d.getByLabel("实际入库数量").fill("2");
  await d.getByLabel("到期日期来源").selectOption("包装到期");
  const today = await page.evaluate(() =>
    new Intl.DateTimeFormat("sv-SE").format(new Date()),
  );
  await d.getByLabel("包装到期日期").fill(today);
  await d.getByRole("button", { name: "确认入库" }).click();
  await expect(d.getByRole("button", { name: "已入库" })).toBeDisabled();
  await d.getByRole("button", { name: "关闭", exact: true }).click();
  await page.locator(".pantry-week a").click();
  await expect(d).toHaveAttribute("aria-label", "牛奶");
  await expect(d).toContainText("今日到期");
  await d.getByRole("button", { name: "其他丢弃", exact: true }).click();
  await d.getByLabel("本次数量").fill("2");
  await d.getByRole("button", { name: "确认其他丢弃" }).click();
  await expect(d).toContainText("0 瓶");
  await d.getByRole("button", { name: "关闭", exact: true }).click();
  await page.getByRole("link", { name: "每周计划" }).click();
  await expect(page.locator(".pantry-week a")).toHaveCount(0);
});
