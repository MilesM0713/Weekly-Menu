import { useEffect, useState } from "react";
import { Dialog, type Common } from "../components/ui";
import { db } from "../db";
import { day } from "../lib/date";
import { uid, type Recipe } from "../types";
import { requirements, adequacy, balance, expiry, displayStock } from "./model";
import { Input, val, number } from "./forms";
import type { Usage } from "./ledger";
type Request = {
  recipe: Recipe;
  date: string;
  servings: number;
  resolve: (value: Usage | null) => void;
};
export async function chooseUsage(
  recipe: Recipe,
  date: string,
  servings = 1,
): Promise<Usage | null> {
  if (
    typeof window === "undefined" ||
    !(await db.links.where("recipeId").equals(recipe.id).count())
  )
    return [];
  return new Promise((resolve) =>
    window.dispatchEvent(
      new CustomEvent("menu-usage", {
        detail: { recipe, date, servings, resolve },
      }),
    ),
  );
}
export function CookingPrompt({ data }: Pick<Common, "data">) {
  const [request, R] = useState<Request>(),
    [servings, S] = useState(1),
    [changes, C] = useState<Record<string, number>>({});
  useEffect(() => {
    const fn = (e: Event) => {
      const req = (e as CustomEvent<Request>).detail;
      R((prev) => {
        if (prev) {
          req.resolve(null);
          return prev;
        }
        return req;
      });
      S(req.servings);
      C({});
    };
    window.addEventListener("menu-usage", fn);
    return () => window.removeEventListener("menu-usage", fn);
  }, []);
  if (!request) return null;
  const needs = requirements(data, request.recipe, request.date, servings),
    suggested = new Map<string, number>();
  for (const n of needs)
    for (const p of n.picks)
      suggested.set(p.batchId, (suggested.get(p.batchId) ?? 0) + p.amount);
  const batches = data.batches.filter(
    (b) =>
      !b.deleted &&
      balance(data, b) > 0 &&
      needs.some((n) => n.foodId === b.foodId),
  );
  const finish = (v: Usage | null) => {
    request.resolve(v);
    R(undefined);
  };
  return (
    <Dialog
      title={"制作消耗 · " + request.recipe.name}
      close={() => finish(null)}
    >
      <label>
        本次制作份数
        <input
          type="number"
          min="0.01"
          step="any"
          value={servings}
          onChange={(e) => {
            S(+e.target.value);
            C({});
          }}
        />
      </label>
      {needs.map((n, i) => (
        <p key={i}>
          {n.name} · 预计 {n.quantity ?? "待确认"} {n.unit} · {n.reason}
        </p>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          finish(
            batches
              .map((b) => ({
                batchId: b.id,
                amount: changes[b.id] ?? suggested.get(b.id) ?? 0,
              }))
              .filter((x) => x.amount > 0),
          );
        }}
      >
        {batches.map((b) => {
          const n = changes[b.id] ?? suggested.get(b.id) ?? 0;
          return (
            <label key={b.id}>
              {data.foods.find((f) => f.id === b.foodId)?.name} · {b.place} ·{" "}
              {expiry(b) ?? "日期未知"}（现有 {balance(data, b)} {b.unit}，建议{" "}
              {suggested.get(b.id) ?? 0}，扣后{" "}
              {Math.round((balance(data, b) - n) * 1e6) / 1e6}）
              <input
                aria-label={"实际扣减 " + b.id}
                type="number"
                min="0"
                step="any"
                max={balance(data, b)}
                value={n}
                onChange={(e) =>
                  C({ ...changes, [b.id]: Number(e.target.value) })
                }
              />
            </label>
          );
        })}
        <div className="actions">
          <button className="primary" disabled={servings <= 0}>
            记录制作并扣减食材
          </button>
          <button type="button" onClick={() => finish([])}>
            仅记录制作次数
          </button>
          <button type="button" onClick={() => finish(null)}>
            取消
          </button>
        </div>
      </form>
    </Dialog>
  );
}
export function RecipeLinks({
  data,
  run,
  recipe,
}: Common & { recipe: Recipe }) {
  const [open, O] = useState(false);
  const links = data.links.filter((l) => l.recipeId === recipe.id),
    needs = requirements(data, recipe, day());
  return (
    <section>
      <h3>库存检查</h3>
      <p>{adequacy(needs)}</p>
      {links.map((l) => (
        <div className="list-line" key={l.id}>
          <span>
            {l.name} · {l.quantity ?? "数量待确认"} {l.unit} / {l.servings} 份{" "}
            {l.optional ? "（可选）" : ""}
          </span>
          <button
            onClick={() => run(() => db.links.delete(l.id), "关联已移除")}
          >
            解除关联
          </button>
        </div>
      ))}
      <button onClick={() => O(true)}>关联库存食材</button>
      {open && (
        <Dialog title="关联库存食材" close={() => O(false)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                food = data.foods.find((x) => x.id === val(f, "food"));
              if (!food) return;
              const line = number(f, "line");
              if (
                await run(
                  () =>
                    db.links.put({
                      id:
                        links.find((l) => line !== undefined && l.line === line)
                          ?.id ?? uid(),
                      recipeId: recipe.id,
                      foodId: food.id,
                      name: food.name,
                      quantity: number(f, "quantity"),
                      unit: val(f, "unit") || food.unit,
                      optional: f.has("optional"),
                      servings: number(f, "servings") ?? 1,
                      line,
                      rawName:
                        line === undefined
                          ? undefined
                          : recipe.ingredients[line]?.name,
                    }),
                  "已关联食材",
                )
              )
                O(false);
            }}
          >
            <label>
              原食材文本
              <select name="line">
                <option value="">额外食材</option>
                {recipe.ingredients.map((v, i) => (
                  <option key={i} value={i}>
                    {v.name} · {v.amount}
                  </option>
                ))}
              </select>
            </label>
            <label>
              库存食材
              <select required name="food">
                {data.foods
                  .filter((f) => !f.deleted)
                  .map((f) => (
                    <option value={f.id} key={f.id}>
                      {f.name} · {displayStock(data, f)}
                    </option>
                  ))}
              </select>
            </label>
            <Input
              name="quantity"
              title="所需数量（可留空）"
              type="number"
              min={0.000001}
            />
            <Input name="unit" title="单位（留空使用食材默认单位）" />
            <Input
              name="servings"
              title="对应用量的份数"
              type="number"
              min={0.000001}
              required
              value={1}
            />
            <label className="check">
              <input name="optional" type="checkbox" />
              可选食材
            </label>
            <button disabled={!data.foods.some((f) => !f.deleted)}>
              保存关联
            </button>
          </form>
        </Dialog>
      )}
    </section>
  );
}
