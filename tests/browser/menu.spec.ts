import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
test("菜谱、照片、周计划、记录与备份完整流程", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "每周饮食计划" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "新建菜谱", exact: true })
    .first()
    .click();
  await page.getByLabel("菜品名称").fill("香菇青菜");
  await page.getByLabel("选择照片").setInputFiles("public/images/kitchen.webp");
  await page.getByLabel("食材及用量").fill("青菜｜200 克");
  await page.getByRole("button", { name: "保存菜谱" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("link", { name: "菜谱库" }).click();
  await page.reload();
  const card = page.locator(".recipe-open");
  await expect(card).toContainText("香菇青菜");
  await expect
    .poll(() =>
      card.locator("img").evaluate((el: HTMLImageElement) => el.naturalWidth),
    )
    .toBe(1200);
  await card.click();
  await page.getByRole("button", { name: "编辑菜谱" }).click();
  await page.getByLabel("菜品名称").fill("香菇炒青菜");
  await page.getByRole("button", { name: "保存菜谱" }).click();
  await expect(page.getByRole("dialog", { name: "编辑菜谱" })).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "香菇炒青菜" })).toBeVisible();
  await page.getByRole("button", { name: "关闭" }).click();
  await page.getByRole("link", { name: "每周计划" }).click();
  await page.getByRole("button", { name: "下周", exact: true }).click();
  const slots = page.locator(".slot button");
  await expect(slots).toHaveCount(21);
  for (let i = 0; i < 21; i++) {
    await slots.nth(i).click();
    await page.locator(".pick").click();
    if (!i) {
      await page.locator(".pick").click();
      await expect(page.locator(".item-row")).toHaveCount(2);
    }
    await page.getByRole("button", { name: "关闭" }).click();
  }
  await page.getByRole("button", { name: "本周", exact: true }).click();
  await expect(page.locator(".filled")).toHaveCount(0);
  await page.getByRole("button", { name: "下周", exact: true }).click();
  await expect(page.locator(".filled")).toHaveCount(21);
  await slots.first().click();
  const firstDish = page.locator(".item-row input[type=checkbox]").first();
  await firstDish.click();
  await expect(firstDish).toBeChecked();
  await page.getByRole("button", { name: "整餐标记完成" }).click();
  await page.getByRole("button", { name: "整餐标记完成" }).click();
  await expect(page.locator(".item-row input[type=checkbox]").last()).toBeChecked();
  await firstDish.click();
  await expect(firstDish).not.toBeChecked();
  await page.getByRole("button", { name: "关闭" }).click();
  await expect(slots.first()).toContainText("部分完成");
  await page.getByRole("link", { name: "制作记录与统计" }).click();
  await expect(page.locator(".item-row")).toHaveCount(1);
  await page.getByRole("button", { name: "删除记录香菇炒青菜" }).click();
  await expect(page.locator(".item-row")).toHaveCount(0);
  await page.getByRole("link", { name: "每周计划" }).click();
  await page.getByRole("button", { name: "下周", exact: true }).click();
  await expect(slots.first()).toContainText("已安排");
  await slots.first().click();
  await page.getByRole("button", { name: "整餐标记完成" }).click();
  await page.getByRole("button", { name: "关闭" }).click();
  await page.getByRole("link", { name: "系统设置" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出全部数据" }).click();
  const backup = await readFile((await (await download).path())!);
  await page.getByRole("button", { name: "清空全部数据" }).click();
  await expect(
    page.getByText("0 道菜谱 · 0 个餐次 · 0 条制作记录"),
  ).toBeVisible();
  await page.getByLabel("导入备份").setInputFiles({
    name: "恢复.json",
    mimeType: "application/json",
    buffer: backup,
  });
  await expect(
    page.getByText("1 道菜谱 · 21 个餐次 · 2 条制作记录"),
  ).toBeVisible();
  await page.getByRole("link", { name: "菜谱库" }).click();
  await expect
    .poll(() =>
      card.locator("img").evaluate((el: HTMLImageElement) => el.naturalWidth),
    )
    .toBe(1200);
  await card.click();
  await page.getByRole("button", { name: "删除菜谱", exact: true }).click();
  await expect(card).toHaveCount(0);
  await page.getByRole("link", { name: "每周计划" }).click();
  await page.getByRole("button", { name: "下周", exact: true }).click();
  await expect(slots.first()).toContainText("香菇炒青菜");
  await expect(slots.first()).toContainText("已完成");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});
