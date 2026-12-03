import { chooseUsage } from "../pantry/Cooking";
import { removeRecord, deduct, type Usage } from "../pantry/ledger";
import { db } from "../db";
import {
  uid,
  now,
  type Plan,
  type Meal,
  type Recipe,
  type Cooking,
} from "../types";
import { day, shift, week } from "./date";
async function active(id: string) {
  const r = await db.recipes.get(id);
  if (!r || r.deleted) throw Error("菜谱已删除，请重新选择");
  return r;
}
export async function addItem(date: string, meal: Meal, recipeId: string) {
  return db.transaction("rw", db.mealPlans, db.recipes, async () => {
    await active(recipeId);
    const plan = (await db.mealPlans.where({ date, meal }).first()) ?? {
      id: uid(),
      date,
      meal,
      items: [],
    };
    await db.mealPlans.put({
      ...plan,
      items: [...plan.items, { id: uid(), recipeId }],
    });
  });
}
export async function changeItem(
  planId: string,
  itemId: string,
  op: "remove" | "up" | "down" | "replace",
  replacement?: string,
) {
  return db.transaction("rw", db.tables, async () => {
    const p = await db.mealPlans.get(planId);
    if (!p) return;
    const i = p.items.findIndex((x) => x.id === itemId);
    if (i < 0) return;
    if (op === "remove" || op === "replace") {
      if (replacement) await active(replacement);
      for (const rec of await db.cookingRecords.where({ itemId }).toArray())
        await removeRecord(rec.id);
      p.items.splice(
        i,
        1,
        ...(replacement ? [{ id: uid(), recipeId: replacement }] : []),
      );
    } else {
      const j = i + (op === "up" ? -1 : 1);
      if (j < 0 || j >= p.items.length) return;
      [p.items[i], p.items[j]] = [p.items[j], p.items[i]];
    }
    if (p.items.length) await db.mealPlans.put(p);
    else await db.mealPlans.delete(p.id);
  });
}
export async function copyWeek(start: string, overwrite = false) {
  return db.transaction("rw", db.tables, async () => {
    const source = await db.mealPlans
      .where("date")
      .anyOf(week(shift(start, -7)))
      .toArray();
    const copied: Plan[] = [];
    for (const p of source) {
      const items = [];
      for (const i of p.items) {
        const r = await db.recipes.get(i.recipeId);
        if (r && !r.deleted)
          items.push({ id: uid(), recipeId: r.id, servings: i.servings });
      }
      if (items.length)
        copied.push({
          id: uid(),
          date: shift(p.date, 7),
          meal: p.meal,
          items,
        });
    }
    if (!copied.length) throw Error("上一周没有可复制的菜品");
    const target = await db.mealPlans
      .where("date")
      .anyOf(week(start))
      .toArray();
    if (target.length && !overwrite) return false;
    for (const p of target) {
      for (const i of p.items) {
        const rec = await db.cookingRecords.where({ itemId: i.id }).first();
        if (rec) {
          delete rec.itemId;
          await db.cookingRecords.put(rec);
        }
      }
      await db.mealPlans.delete(p.id);
    }
    await db.mealPlans.bulkAdd(copied);
    return true;
  });
}
export async function complete(planId: string, done: boolean, itemId?: string) {
  const planned = await db.mealPlans.get(planId),
    usage = new Map<string, Usage>();
  if (done && planned)
    for (const item of planned.items.filter(
      (i) => !itemId || i.id === itemId,
    )) {
      if (await db.cookingRecords.where({ itemId: item.id }).count()) continue;
      const r = await db.recipes.get(item.recipeId);
      if (r) {
        const u = await chooseUsage(r, day(), item.servings);
        if (u === null) throw Error("已取消制作");
        usage.set(item.id, u);
      }
    }

  return db.transaction("rw", db.tables, async () => {
    const p = await db.mealPlans.get(planId);
    if (!p) return;
    for (const i of p.items.filter((i) => !itemId || i.id === itemId)) {
      const q = db.cookingRecords.where({ itemId: i.id });
      if (!done) {
        for (const rec of await q.toArray()) await removeRecord(rec.id);
        continue;
      }
      if (await q.count()) continue;
      const r = await db.recipes.get(i.recipeId);
      if (r && usage.has(i.id)) {
        const record = await db.cookingRecords.add({
          id: uid(),
          recipeId: r.id,
          name: r.name,
          date: day(),
          meal: p.meal,
          itemId: i.id,
          source: "饮食计划",
          created: now(),
          notes: "",
        });
        await deduct(record, usage.get(i.id)!);
      }
    }
  });
}
export async function manual(r: Recipe, date: string, meal?: Meal, notes = "") {
  const usage = await chooseUsage(r, date);
  if (usage === null) throw Error("已取消制作");
  return db.transaction("rw", db.tables, async () => {
    const live = await active(r.id);
    const record: Cooking = {
      id: uid(),
      recipeId: r.id,
      name: live.name,
      date,
      meal,
      notes,
      source: "手动",
      created: now(),
    };
    await db.cookingRecords.add(record);
    await deduct(record.id, usage);
  });
}
