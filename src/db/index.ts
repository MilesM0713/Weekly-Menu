import Dexie, { type Table } from "dexie";
import {
  uid,
  type Recipe,
  type Plan,
  type Cooking,
  type Category,
  type Setting,
} from "../types";
import type { Food, Batch, Move, Shop, Link, Label } from "../pantry/model";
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
  sync!: Table<
    {
      id: string;
      token?: string;
      version?: number;
      baseline?: import("../cloud/sync").Manifest;
      last?: string;
      bytes?: number;
      images?: Record<string, string>;
    },
    string
  >;
  foods!: Table<Food, string>;
  batches!: Table<Batch, string>;
  moves!: Table<Move, string>;
  shopping!: Table<Shop, string>;
  links!: Table<Link, string>;
  labels!: Table<Label, string>;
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
    this.version(3).stores({ sync: "id" });
    this.version(4).stores({
      foods: "id",
      batches: "id,foodId",
      moves: "id,batchId,cookingId,&undoOf",
      shopping: "id,&[week+key]",
      links: "id,recipeId",
      labels: "id",
    });
    if (name.startsWith("weekly-menu-cloud-")) {
      this.use({
        stack: "dbcore",
        name: "include-sync-queue",
        create: (core) => ({
          ...core,
          transaction: (stores, mode, opts) =>
            core.transaction(
              mode === "readwrite" ? [...new Set([...stores, "sync"])] : stores,
              mode,
              opts,
            ),
        }),
      });
      for (const table of [
        this.recipes,
        this.categories,
        this.cookingRecords,
        this.mealPlans,
        this.settings,
        this.foods,
        this.batches,
        this.moves,
        this.shopping,
        this.links,
        this.labels,
      ]) {
        const mark = () => {
          const tx = Dexie.currentTransaction!;
          tx.idbtrans!.objectStore("sync").put({ id: "pending", token: uid() });
          tx.on("complete", () => {
            if (typeof window !== "undefined")
              window.dispatchEvent(new Event("menu-write"));
          });
        };
        table.hook("creating", mark);
        table.hook("updating", mark);
        table.hook("deleting", mark);
      }
    }
    this.on("populate", async (tx) => {
      await tx
        .table("categories")
        .bulkAdd(defaults.map((name) => ({ id: uid(), name })));
      await tx.table("sync").delete("pending");
    });
  }
}
export let db = new MenuDB();
export function selectAccount(id: string) {
  db.close();
  db = new MenuDB("weekly-menu-cloud-" + id);
}
