import Dexie, { type Table } from "dexie";
import {
  uid,
  type Recipe,
  type Plan,
  type Cooking,
  type Category,
  type Setting,
} from "../types";
export const defaults = [
  "荤菜",
  "素菜",
  "主食",
  "汤类",
  "早餐",
  "凉菜",
  "饮品",
  "其他",
];
export class MenuDB extends Dexie {
  recipes!: Table<Recipe, string>;
  mealPlans!: Table<Plan, string>;
  cookingRecords!: Table<Cooking, string>;
  categories!: Table<Category, string>;
  settings!: Table<Setting, string>;
  constructor(name = "weekly-menu-personal") {
    super(name);
    this.version(1).stores({
      recipes: "id,category,created",
      mealPlans: "id,&[date+meal],date",
      cookingRecords: "id,recipeId,date,&itemId",
      categories: "id,&name",
      settings: "id",
    });
    this.version(2)
      .stores({ recipes: "id,category,created,updated" })
      .upgrade((tx) =>
        tx
          .table("recipes")
          .toCollection()
          .modify((r) => {
            r.updated ??= r.created;
            r.deleted ??= false;
          }),
      );
    this.on("populate", (tx) =>
      tx
        .table("categories")
        .bulkAdd(defaults.map((name) => ({ id: uid(), name }))),
    );
  }
}
export const db = new MenuDB();
