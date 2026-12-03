import { db, defaults } from "../db";
import {
  uid,
  now,
  meals,
  levels,
  type Recipe,
  type Cooking,
  type Plan,
  type Category,
  type Setting,
} from "../types";
import { day, local } from "./date";
import { extra, empty, type Pantry } from "../pantry/model";
import { readPantry } from "../pantry/ledger";
import { validate } from "../pantry/validate";
function decodePhoto(r: { photo?: Blob }) {
  if (r.photo !== undefined) {
    const match =
      /^data:(image\/(?:webp|png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/.exec(
        String(r.photo),
      );
    check(match);
    const s = atob(match[2]);
    check(
      match[1] === "image/webp"
        ? s.startsWith("RIFF") && s.slice(8, 12) === "WEBP"
        : match[1] === "image/png"
          ? s.slice(1, 4) === "PNG"
          : s.charCodeAt(0) === 255 && s.charCodeAt(1) === 216,
    );
    r.photo = new Blob([Uint8Array.from(s, (c) => c.charCodeAt(0))], {
      type: match[1],
    });
  }
}
export type Rows = Pantry & {
  recipes: Recipe[];
  mealPlans: Plan[];
  cookingRecords: Cooking[];
  categories: Category[];
  settings: Setting[];
};
export const tables = [
  "recipes",
  "mealPlans",
  "cookingRecords",
  "categories",
  "settings",
  ...extra,
] as const;
export const themeId = "00000000-0000-4000-8000-000000000001";
const uuid = (v: unknown) =>
  typeof v === "string" &&
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const str = (v: unknown) => typeof v === "string";
const timestamp = (v: unknown) =>
  str(v) && Number.isFinite(Date.parse(String(v)));
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("备份格式、数据内容或关联关系无效");
}
const validDay = (s: string) =>
  typeof s === "string" && /^\d{4}-\d\d-\d\d$/.test(s) && day(local(s)) === s;
async function encode(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 16384)
    s += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return "data:" + blob.type + ";base64," + btoa(s);
}
export async function exportData() {
  const rows = await db.transaction("r", db.tables, async () => ({
    ...(await readPantry()),
    recipes: await db.recipes.toArray(),
    mealPlans: await db.mealPlans.toArray(),
    cookingRecords: await db.cookingRecords.toArray(),
    categories: await db.categories.toArray(),
    settings: await db.settings.toArray(),
  }));
  return {
    app: "weekly-menu",
    formatVersion: 2,
    databaseVersion: db.verno,
    exportedAt: now(),
    data: {
      ...rows,
      foods: await Promise.all(
        rows.foods.map(async (f) => ({
          ...f,
          photo: f.photo ? await encode(f.photo) : undefined,
        })),
      ),
      recipes: await Promise.all(
        rows.recipes.map(async (r) => ({
          ...r,
          photo: r.photo ? await encode(r.photo) : undefined,
        })),
      ),
    },
  };
}
export function parseBackup(text: string): Rows {
  const root = JSON.parse(text);
  check(
    root?.app === "weekly-menu" &&
      [2, 3, 4].includes(root.databaseVersion) &&
      (root.databaseVersion !== 4 || root.formatVersion === 2) &&
      timestamp(root.exportedAt) &&
      root.data,
  );
  const rows = root.data as Rows;
  if (root.databaseVersion < 4) for (const t of extra) rows[t] ??= [];
  for (const t of tables) {
    const a = rows[t];
    check(
      Array.isArray(a) &&
        a.every((x) => x && uuid(x.id)) &&
        new Set(a.map((x) => x.id)).size === a.length,
    );
  }
  const cats = new Set(rows.categories.map((c) => c.name));
  check(
    cats.size === rows.categories.length &&
      cats.size > 0 &&
      rows.categories.every((c) => str(c.name) && c.name.trim()),
  );
  const recipes = new Set(rows.recipes.map((r) => r.id));
  for (const r of rows.recipes) {
    check(
      str(r.name) &&
        r.name.trim() &&
        (!r.photoQuality ||
          ["标准", "高清", "节省空间"].includes(r.photoQuality)) &&
        cats.has(r.category) &&
        Array.isArray(r.meals) &&
        r.meals.every((m) => meals.includes(m)) &&
        levels.includes(r.difficulty) &&
        Number.isFinite(r.minutes) &&
        r.minutes >= 0 &&
        timestamp(r.created) &&
        timestamp(r.updated) &&
        typeof r.deleted === "boolean" &&
        typeof r.favorite === "boolean" &&
        str(r.notes) &&
        Array.isArray(r.steps) &&
        r.steps.every(str),
    );
    for (const a of [r.ingredients, r.seasonings])
      check(
        Array.isArray(a) && a.every((v) => v && str(v.name) && str(v.amount)),
      );
    decodePhoto(r);
  }
  const slots = new Set<string>(),
    items = new Map<string, string>();
  for (const p of rows.mealPlans) {
    const key = p.date + p.meal;
    check(
      validDay(p.date) &&
        meals.includes(p.meal) &&
        !slots.has(key) &&
        Array.isArray(p.items) &&
        p.items.length,
    );
    slots.add(key);
    for (const i of p.items) {
      check(
        i &&
          uuid(i.id) &&
          !items.has(i.id) &&
          recipes.has(i.recipeId) &&
          (i.servings === undefined ||
            (Number.isFinite(i.servings) && i.servings > 0)),
      );
      items.set(i.id, i.recipeId);
    }
  }
  const linked = new Set<string>();
  for (const r of rows.cookingRecords) {
    check(
      recipes.has(r.recipeId) &&
        validDay(r.date) &&
        str(r.name) &&
        str(r.notes) &&
        timestamp(r.created) &&
        ["手动", "饮食计划"].includes(r.source) &&
        (r.meal === undefined || meals.includes(r.meal)),
    );
    if (r.itemId !== undefined) {
      check(
        r.source === "饮食计划" &&
          items.get(r.itemId) === r.recipeId &&
          !linked.has(r.itemId),
      );
      linked.add(r.itemId);
    }
  }
  check(
    rows.settings.every(
      (x) =>
        x.id === themeId &&
        (x.reminderDays === undefined ||
          (Number.isInteger(x.reminderDays) &&
            x.reminderDays >= 0 &&
            x.reminderDays <= 365)) &&
        ["浅色", "深色", "跟随系统"].includes(x.value) &&
        (!x.quality || ["标准", "节省空间", "高清"].includes(x.quality)),
    ),
  );
  for (const f of rows.foods) decodePhoto(f);
  validate(rows, recipes);
  return rows;
}
export async function restore(
  rows: Rows,
  mode: "merge" | "replace" = "replace",
) {
  await db.transaction("rw", db.tables, async () => {
    for (const t of tables) {
      const records = rows[t];
      const ids = new Set(records.map((r) => r.id));
      if (ids.size !== records.length) throw Error("重复的业务 ID");
      const table = db.table(t),
        keys = await table.toCollection().primaryKeys();
      if (mode === "replace")
        await table.bulkDelete(keys.filter((key) => !ids.has(String(key))));
      const existing = new Set(keys);
      const addition =
        mode === "replace"
          ? records
          : records.filter((row) => !existing.has(row.id));
      if (mode === "merge" && t === "categories") {
        const names = new Set(
          (await db.categories.toArray()).map((c) => c.name),
        );
        await db.categories.bulkAdd(
          (addition as Category[]).filter((c) => !names.has(c.name)),
        );
      } else await table.bulkPut(addition);
    }
    if (mode === "merge") {
      const all = Object.fromEntries(
        await Promise.all(
          tables.map(async (t) => [t, await db.table(t).toArray()]),
        ),
      ) as Rows;
      parseBackup(
        JSON.stringify({
          app: "weekly-menu",
          databaseVersion: 4,
          formatVersion: 2,
          exportedAt: now(),
          data: {
            ...all,
            recipes: all.recipes.map(({ photo, ...r }) => r),
            foods: all.foods.map(({ photo, ...r }) => r),
          },
        }),
      );
    }
  });
}
export function clearAll() {
  return restore({
    ...empty(),
    recipes: [],
    mealPlans: [],
    cookingRecords: [],
    categories: defaults.map((name) => ({ id: uid(), name })),
    settings: [],
  });
}
