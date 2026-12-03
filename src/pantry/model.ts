import { day, local, shift } from "../lib/date";
import type { Recipe, Plan, Cooking } from "../types";
export const categories = [
  "蔬菜",
  "水果",
  "肉类",
  "水产海鲜",
  "蛋类",
  "奶制品",
  "豆制品",
  "米面粮油",
  "调味料",
  "冷冻食品",
  "速食食品",
  "饮品",
  "其他",
];
export const locations = [
  "冰箱冷藏",
  "冰箱冷冻",
  "常温储存",
  "厨房储物柜",
  "其他",
];
export const units = [
  "g",
  "kg",
  "mL",
  "L",
  "个",
  "根",
  "颗",
  "袋",
  "盒",
  "瓶",
  "包",
  "份",
];
export interface Food {
  id: string;
  name: string;
  category: string;
  unit: string;
  place: string;
  life?: number;
  low?: number;
  notes: string;
  photo?: Blob;
  photoQuality?: Recipe["photoQuality"];
  created: string;
  updated: string;
  deleted: boolean;
  conversions?: Record<string, number>;
}
export interface Batch {
  id: string;
  foodId: string;
  initial: number;
  unit: string;
  bought: string;
  produced?: string;
  opened?: string;
  openDays?: number;
  life?: number;
  expires?: string;
  source: string;
  place: string;
  price?: number;
  notes: string;
  created: string;
  updated: string;
  deleted: boolean;
}
export const kinds = [
  "购买入库",
  "手动入库",
  "手动消耗",
  "菜谱制作消耗",
  "过期丢弃",
  "其他丢弃",
  "库存修正",
  "撤销操作",
] as const;
export interface Move {
  id: string;
  foodId: string;
  batchId: string;
  delta: number;
  kind: (typeof kinds)[number];
  created: string;
  date: string;
  notes: string;
  cookingId?: string;
  undoOf?: string;
}
export interface Link {
  id: string;
  recipeId: string;
  foodId: string;
  name: string;
  quantity?: number;
  unit: string;
  optional: boolean;
  servings: number;
  line?: number;
  rawName?: string;
}
export interface Shop {
  id: string;
  week: string;
  key: string;
  name: string;
  foodId?: string;
  quantity?: number;
  unit: string;
  category: string;
  bought: boolean;
  deleted: boolean;
  received?: string;
}
export interface Label {
  id: string;
  kind: "分类" | "位置" | "单位";
  name: string;
}
export interface Pantry {
  foods: Food[];
  batches: Batch[];
  moves: Move[];
  links: Link[];
  shopping: Shop[];
  labels: Label[];
}
export const extra = [
  "foods",
  "batches",
  "moves",
  "links",
  "shopping",
  "labels",
] as const;
export const empty = (): Pantry => ({
  foods: [],
  batches: [],
  moves: [],
  links: [],
  shopping: [],
  labels: [],
});
export const round = (n: number) => Math.round(n * 1e6) / 1e6;
export function balance(p: Pantry, b: Batch) {
  return round(
    p.moves.filter((m) => m.batchId === b.id).reduce((s, m) => s + m.delta, 0),
  );
}
export function expiry(b: Batch) {
  return [
    b.expires,
    b.opened && b.openDays !== undefined ? shift(b.opened, b.openDays) : "",
  ]
    .filter((s): s is string => !!s)
    .sort()[0];
}
export function days(date: string, today = day()) {
  return Math.round(
    (local(date).getTime() - local(today).getTime()) / 86400000,
  );
}
export function state(b: Batch, today: string, warn = 3) {
  const end = expiry(b);
  if (!end) return "日期未知";
  const n = days(end, today);
  return n < 0
    ? "已到期"
    : n === 0
      ? "今日到期"
      : n <= warn
        ? "即将到期"
        : n <= Math.max(7, warn)
          ? "临近到期"
          : "未到期";
}
export function factor(
  food: Food,
  from: string,
  to: string,
): number | undefined {
  if (from === to) return 1;
  const scale = (s: string): [string, number] =>
    s === "kg" ? ["g", 1000] : s === "L" ? ["mL", 1000] : [s, 1];
  const [a, x] = scale(from),
    [b, y] = scale(to);
  if (a === b) return x / y;
  const relative = (u: string) => {
    const [group, m] = scale(u),
      [base, n] = scale(food.unit);
    if (group === base) return m / n;
    for (const [custom, ratio] of Object.entries(food.conversions ?? {})) {
      const [g, k] = scale(custom);
      if (g === group && ratio > 0) return (ratio * m) / k;
    }
    return undefined;
  };
  const l = relative(from),
    r = relative(to);
  return l && r ? l / r : undefined;
}
export function totals(p: Pantry, f: Food) {
  const sums = new Map<string, number>();
  for (const b of p.batches.filter((b) => !b.deleted && b.foodId === f.id)) {
    const n = balance(p, b);
    if (n <= 0) continue;
    const k = factor(f, b.unit, f.unit);
    const u = k ? f.unit : b.unit;
    sums.set(u, round((sums.get(u) ?? 0) + n * (k ?? 1)));
  }
  return sums;
}
export function stock(p: Pantry, f: Food) {
  const m = totals(p, f);
  if (!m.size) return "已用完";
  if (f.low !== undefined) {
    if ((m.get(f.unit) ?? 0) < f.low)
      return m.size > (m.has(f.unit) ? 1 : 0) ? "单位待确认" : "库存不足";
  }
  return "有库存";
}
export const displayStock = (p: Pantry, f: Food) =>
  [...totals(p, f)].map(([u, n]) => n + " " + u).join(" + ") || "0 " + f.unit;
export interface Need {
  name: string;
  foodId?: string;
  unit: string;
  quantity?: number;
  missing?: number;
  reason: string;
  picks: { batchId: string; amount: number }[];
}
export function requirements(
  p: Pantry,
  r: Recipe,
  date: string,
  servings = 1,
  available = new Map(p.batches.map((b) => [b.id, balance(p, b)])),
): Need[] {
  const links = p.links.filter((l) => l.recipeId === r.id && !l.optional),
    needs: Need[] = [];
  for (const ln of links) {
    const f = p.foods.find((f) => f.id === ln.foodId && !f.deleted),
      qty =
        ln.quantity === undefined
          ? undefined
          : round((ln.quantity * servings) / ln.servings);
    const need: Need = {
      name: f?.name ?? ln.name,
      foodId: f?.id,
      unit: ln.unit,
      quantity: qty,
      reason: "",
      picks: [],
    };
    needs.push(need);
    if (!f || qty === undefined) {
      need.reason = f ? "数量待确认" : "尚未关联食材";
      continue;
    }
    let left = qty,
      unknown = false;
    const eligible = p.batches
      .filter(
        (b) =>
          b.foodId === f.id && !b.deleted && (!expiry(b) || expiry(b)! >= date),
      )
      .sort(
        (a, b) =>
          (expiry(a) ?? "9999").localeCompare(expiry(b) ?? "9999") ||
          a.bought.localeCompare(b.bought) ||
          a.created.localeCompare(b.created),
      );
    for (const b of eligible) {
      if (left <= 0) break;
      const n = available.get(b.id) ?? 0;
      if (n <= 0) continue;
      const ratio = factor(f, b.unit, ln.unit);
      if (!ratio) {
        unknown = true;
        continue;
      }
      const take = round(Math.min(n, left / ratio));
      if (!take) continue;
      need.picks.push({ batchId: b.id, amount: take });
      available.set(b.id, round(n - take));
      left = round(left - take * ratio);
    }
    need.missing = Math.max(0, left);
    need.reason =
      left <= 0 ? "食材充足" : unknown ? "单位无法换算" : "食材不足";
  }
  r.ingredients.forEach((i, index) => {
    if (
      !p.links.some(
        (l) =>
          l.recipeId === r.id &&
          l.line === index &&
          (!l.rawName || l.rawName === i.name),
      )
    )
      needs.push({
        name: i.name,
        unit: i.amount,
        reason: "尚未关联食材",
        picks: [],
      });
  });
  return needs;
}
export function adequacy(needs: Need[]) {
  if (!needs.length) return "尚未关联食材";
  for (const v of ["尚未关联食材", "数量待确认", "单位无法换算"])
    if (needs.some((n) => n.reason === v)) return v;
  return needs.every((n) => !n.missing)
    ? "食材充足"
    : needs.some((n) => n.picks.length)
      ? "部分食材不足"
      : "食材不足";
}
export function weekly(
  p: Pantry,
  recipes: Recipe[],
  plans: Plan[],
  records: Cooking[],
  start: string,
  today = day(),
) {
  const available = new Map(p.batches.map((b) => [b.id, balance(p, b)])),
    result = new Map<string, Omit<Shop, "id" | "deleted" | "bought">>(),
    warnings = new Set<string>();
  for (const plan of [...plans]
    .filter((pl) => pl.date >= start && pl.date <= shift(start, 6))
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        ["早餐", "午餐", "晚餐"].indexOf(a.meal) -
          ["早餐", "午餐", "晚餐"].indexOf(b.meal),
    )) {
    for (const item of plan.items) {
      if (records.some((c) => c.itemId === item.id)) continue;
      const r = recipes.find((r) => r.id === item.recipeId);
      if (!r) continue;
      for (const n of requirements(
        p,
        r,
        plan.date > today ? plan.date : today,
        item.servings ?? 1,
        available,
      )) {
        if (n.reason === "食材充足") continue;
        const f = p.foods.find((f) => f.id === n.foodId);
        if (
          f &&
          p.batches.some(
            (b) =>
              b.foodId === f.id &&
              balance(p, b) > 0 &&
              expiry(b) &&
              expiry(b)! < plan.date,
          )
        )
          warnings.add(plan.date + " " + f.name + "：有批次早于制作日到期");
        const k = f && factor(f, n.unit, f.unit),
          unit = k ? f!.unit : n.unit,
          key = JSON.stringify([n.foodId ?? n.name, unit, n.reason]);
        const row = result.get(key) ?? {
          key,
          week: start,
          name: n.name,
          foodId: n.foodId,
          unit,
          category: f?.category ?? "待确认",
          quantity: undefined,
        };
        if (n.reason === "食材不足")
          row.quantity = round(
            (row.quantity ?? 0) + (n.missing ?? 0) * (k ?? 1),
          );
        result.set(key, row);
      }
    }
  }
  return { rows: [...result.values()], warnings: [...warnings] };
}
