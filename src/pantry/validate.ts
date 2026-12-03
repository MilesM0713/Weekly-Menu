import { extra, kinds, balance, type Pantry } from "./model";
import { day, local } from "../lib/date";
export const validId = (s: unknown) =>
  typeof s === "string" &&
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
const date = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s) && day(local(s)) === s;
const num = (n: unknown) => typeof n === "number" && Number.isFinite(n);
function check(b: unknown): asserts b {
  if (!b) throw Error("食材数据或关联无效，未更改本地库存");
}
export function validate(p: Pantry, recipes: Set<string>) {
  for (const t of extra) {
    check(
      Array.isArray(p[t]) &&
        p[t].every((x) => x && validId(x.id)) &&
        new Set(p[t].map((x) => x.id)).size === p[t].length,
    );
  }
  const foods = new Set(p.foods.map((f) => f.id)),
    batches = new Map(p.batches.map((b) => [b.id, b])),
    reversed = new Set<string>();
  for (const f of p.foods) {
    check(
      [f.name, f.unit, f.category, f.place].every(
        (s) => typeof s === "string" && s.trim(),
      ) &&
        typeof f.notes === "string" &&
        typeof f.deleted === "boolean" &&
        Number.isFinite(Date.parse(f.updated)) &&
        Number.isFinite(Date.parse(f.created)),
    );
    check(
      (!f.photoQuality ||
        ["标准", "节省空间", "高清"].includes(f.photoQuality)) &&
        (f.life === undefined || Number.isInteger(f.life)),
    );
    check(
      [f.low, f.life].every((n) => n === undefined || (num(n) && n >= 0)) &&
        Object.values(f.conversions ?? {}).every((n) => num(n) && n > 0),
    );
  }
  for (const b of p.batches) {
    check(
      foods.has(b.foodId) &&
        num(b.initial) &&
        b.initial > 0 &&
        date(b.bought) &&
        typeof b.unit === "string" &&
        b.unit.trim() &&
        typeof b.place === "string" &&
        typeof b.deleted === "boolean",
    );
    check(
      typeof b.notes === "string" &&
        ["未知", "包装到期", "生产日期", "参考储存"].includes(b.source) &&
        Number.isFinite(Date.parse(b.created)) &&
        Number.isFinite(Date.parse(b.updated)) &&
        [b.life, b.openDays].every(
          (n) => n === undefined || Number.isInteger(n),
        ),
    );
    check(
      [b.produced, b.opened, b.expires].every((d) => !d || date(d)) &&
        [b.openDays, b.life, b.price].every(
          (n) => n === undefined || (num(n) && n >= 0),
        ),
    );
    if (balance(p, b) < 0)
      throw Error("合并后的库存不足，请先撤销或调整本机的消耗，再同步");
  }
  for (const m of p.moves) {
    check(
      batches.get(m.batchId)?.foodId === m.foodId &&
        num(m.delta) &&
        m.delta !== 0 &&
        kinds.includes(m.kind) &&
        date(m.date) &&
        Number.isFinite(Date.parse(m.created)),
    );
    check(
      typeof m.notes === "string" &&
        (!m.cookingId || validId(m.cookingId)) &&
        (m.kind === "撤销操作") === !!m.undoOf,
    );
    if (m.kind.endsWith("消耗") || m.kind.endsWith("丢弃")) check(m.delta < 0);
    if (m.kind.endsWith("入库")) check(m.delta > 0);
    if (m.undoOf) {
      const orig = p.moves.find((v) => v.id === m.undoOf);
      check(
        orig &&
          !orig.undoOf &&
          orig.batchId === m.batchId &&
          orig.delta === -m.delta &&
          !reversed.has(orig.id),
      );
      reversed.add(orig.id);
    }
  }
  for (const l of p.links)
    check(
      recipes.has(l.recipeId) &&
        foods.has(l.foodId) &&
        typeof l.unit === "string" &&
        typeof l.name === "string" &&
        (l.line === undefined || (Number.isInteger(l.line) && l.line >= 0)) &&
        typeof l.optional === "boolean" &&
        num(l.servings) &&
        l.servings > 0 &&
        (l.quantity === undefined || (num(l.quantity) && l.quantity > 0)),
    );
  for (const s of p.shopping)
    check(
      date(s.week) &&
        typeof s.key === "string" &&
        typeof s.name === "string" &&
        typeof s.unit === "string" &&
        typeof s.bought === "boolean" &&
        typeof s.deleted === "boolean" &&
        (!s.foodId || foods.has(s.foodId)) &&
        (!s.received || batches.has(s.received)) &&
        (s.quantity === undefined || (num(s.quantity) && s.quantity >= 0)),
    );
  check(
    new Set(p.shopping.map((s) => s.week + s.key)).size === p.shopping.length,
  );
  for (const l of p.labels)
    check(
      ["分类", "位置", "单位"].includes(l.kind) &&
        typeof l.name === "string" &&
        l.name.trim(),
    );
}
