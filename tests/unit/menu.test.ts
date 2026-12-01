import "fake-indexeddb/auto";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db, MenuDB } from "../../src/db";
import { day, local, monday, shift, week } from "../../src/lib/date";
import {
  addItem,
  changeItem,
  complete,
  copyWeek,
  manual,
} from "../../src/lib/actions";
import {
  clearAll,
  exportData,
  parseBackup,
  restore,
} from "../../src/lib/backup";
import { uid, now, meals, type Recipe } from "../../src/types";
const id = uid(),
  start = "2027-01-04";
const recipe: Recipe = {
  id,
  name: "豆腐",
  category: "荤菜",
  photo: new Blob(["RIFF0000WEBPVP8 "], { type: "image/webp" }),
  meals: [],
  ingredients: [{ name: "豆腐", amount: "1 块" }],
  seasonings: [],
  steps: ["切块"],
  minutes: 10,
  difficulty: "简单",
  notes: "",
  favorite: true,
  created: now(),
  updated: now(),
  deleted: false,
};
beforeEach(async () => {
  await clearAll();
  await db.recipes.add(recipe);
});
afterAll(() => db.delete());
it("本地周一、跨月、跨年与闰日", () => {
  expect(monday("2027-01-01")).toBe("2026-12-28");
  expect(shift("2024-02-28", 1)).toBe("2024-02-29");
  expect(shift("2024-02-29", 1)).toBe("2024-03-01");
  expect(day(local("2026-12-01"))).toBe("2026-12-01");
});
it("两周的 21 个餐次互相隔离，复制检查冲突且使用新 ID", async () => {
  for (const d of week(start)) for (const m of meals) await addItem(d, m, id);
  await Promise.all([addItem(start, "早餐", id), addItem(start, "早餐", id)]);
  const next = shift(start, 7);
  expect(await copyWeek(next)).toBe(true);
  expect(await copyWeek(next)).toBe(false);
  expect(await db.mealPlans.count()).toBe(42);
  const rows = await db.mealPlans.toArray();
  expect(new Set(rows.flatMap((r) => r.items.map((i) => i.id))).size).toBe(46);
  expect(await db.cookingRecords.count()).toBe(0);
});
it("并发完成幂等、整餐补全，仅撤销指定关联记录", async () => {
  await addItem(start, "午餐", id);
  await addItem(start, "午餐", id);
  const p = (await db.mealPlans.toArray())[0];
  await manual(recipe, start);
  await Promise.all(
    Array.from({ length: 6 }, () => complete(p.id, true, p.items[0].id)),
  );
  expect(await db.cookingRecords.count()).toBe(2);
  await complete(p.id, true);
  expect(await db.cookingRecords.count()).toBe(3);
  await complete(p.id, false, p.items[0].id);
  expect(await db.cookingRecords.count()).toBe(2);
  await complete(p.id, false);
  expect((await db.cookingRecords.toArray())[0].source).toBe("手动");
});
it("软删除保留历史并阻止新安排", async () => {
  await addItem(start, "晚餐", id);
  const p = (await db.mealPlans.toArray())[0];
  await complete(p.id, true);
  await db.recipes.update(id, { deleted: true });
  await expect(addItem(start, "午餐", id)).rejects.toThrow();
  expect(await db.mealPlans.get(p.id)).toEqual(p);
  expect((await db.cookingRecords.toArray())[0].name).toBe("豆腐");
});
it("排序与替换保持其他菜品及记录", async () => {
  await addItem(start, "午餐", id);
  await addItem(start, "午餐", id);
  const p = (await db.mealPlans.toArray())[0];
  await complete(p.id, true);
  await changeItem(p.id, p.items[1].id, "up");
  expect((await db.mealPlans.get(p.id))?.items[0].id).toBe(p.items[1].id);
  await changeItem(p.id, p.items[0].id, "replace", id);
  expect(await db.cookingRecords.count()).toBe(1);
});
it("备份往返包含照片及关联，错误关联或事务失败保留原数据", async () => {
  await addItem(start, "早餐", id);
  await complete((await db.mealPlans.toArray())[0].id, true);
  const backup = await exportData();
  const rows = parseBackup(JSON.stringify(backup));
  await clearAll();
  await restore(rows);
  expect((await exportData()).data).toEqual(backup.data);
  backup.data.cookingRecords[0].itemId = uid();
  expect(() => parseBackup(JSON.stringify(backup))).toThrow();
  await expect(
    restore({ ...rows, categories: [...rows.categories, rows.categories[0]] }),
  ).rejects.toThrow();
  expect(await db.recipes.count()).toBe(1);
  expect(await db.cookingRecords.count()).toBe(1);
});
it("版本升级保留已有菜谱", async () => {
  const Dexie = (await import("dexie")).default;
  const name = "test-upgrade-" + uid();
  const old = new Dexie(name);
  old.version(1).stores({
    recipes: "id,category,created",
    mealPlans: "id,&[date+meal],date",
    cookingRecords: "id,recipeId,date,&itemId",
    categories: "id,&name",
    settings: "id",
  });
  await old
    .table("recipes")
    .add({ ...recipe, updated: undefined, deleted: undefined });
  old.close();
  const db2 = new MenuDB(name);
  expect((await db2.recipes.get(id))?.updated).toBe(recipe.created);
  await db2.delete();
});
