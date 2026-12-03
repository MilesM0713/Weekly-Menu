import "fake-indexeddb/auto";
import { it, expect, afterEach } from "vitest";
import Dexie from "dexie";
import { db, MenuDB } from "../../src/db";
import { uid, now, type Recipe } from "../../src/types";
import {
  clearAll,
  exportData,
  parseBackup,
  restore,
} from "../../src/lib/backup";
import {
  applyMove,
  deduct,
  receive,
  reverse,
  removeRecord,
  readPantry,
} from "../../src/pantry/ledger";
import {
  balance,
  days,
  state,
  empty,
  expiry,
  requirements,
  factor,
  weekly,
  adequacy,
  type Food,
  type Batch,
  type Move,
} from "../../src/pantry/model";
import { mergeSnapshots } from "../../src/cloud/merge";
import { validate } from "../../src/pantry/validate";
const food: Food = {
  id: uid(),
  name: "鸡蛋",
  category: "蛋类",
  unit: "个",
  place: "冰箱冷藏",
  created: now(),
  updated: now(),
  deleted: false,
  notes: "",
};
const batch = (n: number, date?: string): Batch => ({
  id: uid(),
  foodId: food.id,
  initial: n,
  unit: "个",
  bought: "2024-02-20",
  place: food.place,
  source: date ? "包装到期" : "未知",
  expires: date,
  notes: "",
  created: now(),
  updated: now(),
  deleted: false,
});
const move = (b: Batch, n: number, kind: Move["kind"] = "购买入库"): Move => ({
  id: uid(),
  foodId: food.id,
  batchId: b.id,
  delta: n,
  kind,
  date: b.bought,
  created: now(),
  notes: "",
});
const recipe: Recipe = {
  id: uid(),
  name: "煎蛋",
  meals: [],
  category: "其他",
  ingredients: [{ name: "鸡蛋", amount: "2个" }],
  seasonings: [],
  steps: [],
  minutes: 3,
  difficulty: "简单",
  notes: "",
  favorite: false,
  created: now(),
  updated: now(),
  deleted: false,
};
afterEach(async () => {
  await clearAll();
});
it("增量升级 v3 保留五张旧表、菜谱图片及业务键", async () => {
  const name = "upgrade-" + uid(),
    old = new Dexie(name);
  old
    .version(3)
    .stores({
      recipes: "id,category,created,updated",
      mealPlans: "id,&[date+meal],date",
      cookingRecords: "id,recipeId,date,&itemId",
      categories: "id,&name",
      settings: "id",
      sync: "id",
    });
  const expected = { ...recipe, photo: new Blob(["test bytes"]) };
  await old.table("recipes").add(expected);
  const saved: Record<string, object[]> = {};
  for (const t of ["mealPlans", "cookingRecords", "categories", "settings"]) {
    saved[t] = [{ id: uid(), marker: t }];
    await old.table(t).bulkAdd(saved[t]);
  }
  old.close();
  const upgraded = new MenuDB(name);
  expect(await upgraded.foods.count()).toBe(0);
  expect(await upgraded.recipes.get(recipe.id)).toEqual(expected);
  for (const [t, rows] of Object.entries(saved))
    expect(await upgraded.table(t).toArray()).toEqual(rows);
  await upgraded.delete();
});
it("到期日按本地日历计算，并取开封与原始期限的较早者", () => {
  const b = batch(8, "2024-03-01");
  b.opened = "2024-02-28";
  b.openDays = 1;
  expect(expiry(b)).toBe("2024-02-29");
  expect(state(b, "2024-02-29")).toBe("今日到期");
  expect(days("2027-01-01", "2026-12-31")).toBe(1);
  expect(state(b, "2024-03-01")).toBe("已到期");
  expect(state(batch(1), "2024-02-29")).toBe("日期未知");
});
it("独立批次、幂等入库、制作扣减及撤销，负库存回滚", async () => {
  await db.foods.add(food);
  const b = batch(8);
  await receive(b);
  await receive(b);
  await receive(batch(2));
  const id = uid();
  await deduct(id, [{ batchId: b.id, amount: 3 }]);
  await deduct(id, [{ batchId: b.id, amount: 3 }]);
  expect(balance(await readPantry(), b)).toBe(5);
  await expect(applyMove(move(b, -6, "手动消耗"))).rejects.toThrow();
  await removeRecord(id);
  await removeRecord(id);
  expect(balance(await readPantry(), b)).toBe(8);
  expect(await db.batches.count()).toBe(2);
  const m = move(b, -8, "过期丢弃");
  await applyMove(m);
  expect(balance(await readPantry(), b)).toBe(0);
  await reverse(m);
  expect(balance(await readPantry(), b)).toBe(8);
});
it("FEFO 分配、制作份数、未知关联和同维度单位", () => {
  const p = empty(),
    first = batch(3, "2024-02-27"),
    last = batch(2),
    expired = batch(100, "2024-02-25");
  p.foods = [food];
  p.batches = [last, expired, first];
  p.moves = p.batches.map((b) => move(b, b.initial));
  p.links = [
    {
      id: uid(),
      recipeId: recipe.id,
      foodId: food.id,
      name: food.name,
      quantity: 2,
      unit: "个",
      servings: 1,
      line: 0,
      optional: false,
    },
  ];
  expect(requirements(p, recipe, "2024-02-26")[0].picks[0].batchId).toBe(
    first.id,
  );
  expect(factor(food, "kg", "g")).toBe(1000);
  expect(factor(food, "个", "g")).toBeUndefined();
  expect(factor({ ...food, conversions: { 盒: 6 } }, "盒", "个")).toBe(6);
  const plans = ["2024-02-26", "2024-02-28"].map((date) => ({
    id: uid(),
    date,
    meal: "早餐" as const,
    items: [{ id: uid(), recipeId: recipe.id, servings: 2 }],
  }));
  const list = weekly(p, [recipe], plans, [], "2024-02-26", "2024-02-26");
  expect(list.rows[0].quantity).toBe(3);
  expect(list.warnings.length).toBeGreaterThan(0);
  expect(
    weekly(
      p,
      [recipe],
      plans,
      [{ itemId: plans[0].items[0].id } as any],
      "2024-02-26",
      "2024-02-26",
    ).rows[0].quantity,
  ).toBe(2);
  p.links = [];
  expect(adequacy(requirements(p, recipe, "2024-02-26"))).toBe("尚未关联食材");
});
it("三方合并保留两设备消耗；重复批次不重扣，超量时拒绝合并", () => {
  const b = batch(8);
  const initial = {
    ...empty(),
    recipes: [],
    categories: [],
    settings: [],
    cookingRecords: [],
    mealPlans: [],
    foods: [food],
    batches: [b],
    moves: [move(b, 8)],
  };
  const a = { ...initial, moves: [...initial.moves, move(b, -2, "手动消耗")] },
    c = { ...initial, moves: [...initial.moves, move(b, -3, "手动消耗")] };
  const merged = mergeSnapshots(initial, a, c);
  expect(balance(merged, b)).toBe(3);
  expect(balance(mergeSnapshots(initial, a, a), b)).toBe(6);
  const bad = mergeSnapshots(initial, a, {
    ...c,
    moves: [...c.moves, move(b, -4, "手动消耗")],
  });
  expect(() => validate(bad, new Set())).toThrow("库存不足");
  expect(balance(a, b)).toBe(6);
});
it("新备份恢复封面与流水，旧备份合并保留库存", async () => {
  const bytes = "RIFF1234WEBPpixel";
  await db.foods.add({
    ...food,
    photo: new Blob([bytes], { type: "image/webp" }),
  });
  const b = batch(8);
  await receive(b);
  const backup = await exportData(),
    parsed = parseBackup(JSON.stringify(backup));
  await clearAll();
  await restore(parsed);
  expect(await (await db.foods.get(food.id))?.photo?.text()).toBe(bytes);
  expect(balance(await readPantry(), b)).toBe(8);
  const legacy = { ...backup, databaseVersion: 3, data: { ...backup.data } };
  for (const key of Object.keys(empty())) delete (legacy.data as any)[key];
  await restore(parseBackup(JSON.stringify(legacy)), "merge");
  expect(await db.moves.count()).toBe(1);
});
