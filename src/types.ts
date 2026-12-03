export const meals = ["早餐", "午餐", "晚餐"] as const;
export type Meal = (typeof meals)[number];
export const levels = ["简单", "普通", "较难"] as const;
export type Ingredient = { name: string; amount: string };
export interface Recipe {
  id: string;
  name: string;
  photo?: Blob;
  photoQuality?: import("./lib/imageCodec").Quality;
  category: string;
  meals: Meal[];
  ingredients: Ingredient[];
  seasonings: Ingredient[];
  steps: string[];
  minutes: number;
  difficulty: (typeof levels)[number];
  notes: string;
  favorite: boolean;
  created: string;
  updated: string;
  deleted: boolean;
}
export interface Plan {
  id: string;
  date: string;
  meal: Meal;
  items: { id: string; recipeId: string; servings?: number }[];
}
export interface Cooking {
  id: string;
  recipeId: string;
  name: string;
  date: string;
  meal?: Meal;
  itemId?: string;
  source: "手动" | "饮食计划";
  created: string;
  notes: string;
}
export interface Category {
  id: string;
  name: string;
}
export interface Setting {
  reminderDays?: number;
  quality?: import("./lib/imageCodec").Quality;
  id: string;
  value: "浅色" | "深色" | "跟随系统";
}
export const uid = () => crypto.randomUUID();
export const now = () => new Date().toISOString();
