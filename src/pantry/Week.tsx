import { useState } from "react";
import { db } from "../db";
import { uid } from "../types";
import { day } from "../lib/date";
import { Dialog, type Common } from "../components/ui";
import {
  requirements,
  weekly,
  adequacy,
  balance,
  type Shop,
  type Food,
} from "./model";
import { useToday, reminders } from "./PantryPage";
import { BatchForm, Input, Lists, val, number } from "./forms";
export function InventoryStats({ data }: Pick<Common, "data">) {
  const today = useToday(),
    month = today.slice(0, 7),
    moves = data.moves.filter(
      (m) => !m.undoOf && !data.moves.some((v) => v.undoOf === m.id),
    ),
    current = moves.filter((m) => m.date.startsWith(month)),
    incoming = current.filter((m) => m.kind.endsWith("入库")),
    purchases = incoming
      .filter((m) => m.kind === "购买入库")
      .map((m) => data.batches.find((b) => b.id === m.batchId)?.price)
      .filter((v): v is number => v !== undefined);
  const rank = new Map<string, number>();
  for (const m of moves.filter((m) => m.kind.endsWith("消耗")))
    rank.set(m.foodId, (rank.get(m.foodId) ?? 0) + 1);
  return (
    <section className="panel">
      <h2>食材库存统计</h2>
      <p>
        在库{" "}
        {
          new Set(
            data.batches
              .filter(
                (b) =>
                  !b.deleted &&
                  balance(data, b) > 0 &&
                  data.foods.some((f) => !f.deleted && f.id === b.foodId),
              )
              .map((b) => b.foodId),
          ).size
        }{" "}
        种 · 临期{" "}
        {reminders(data, today).filter((b) => expiry(b)! >= today).length} 批
      </p>
      <p>
        本月入库 {incoming.length} 次 · 消耗{" "}
        {current.filter((m) => m.kind.endsWith("消耗")).length} 笔 · 到期丢弃{" "}
        {current.filter((m) => m.kind === "过期丢弃").length} 笔
      </p>
      <p>
        本月采购支出：
        {purchases.length
          ? "¥" +
            purchases.reduce((s, v) => s + v, 0).toFixed(2) +
            "（" +
            purchases.length +
            " 笔有价格）"
          : "暂无价格记录"}
      </p>
      <h3>常用食材</h3>
      {[...rank]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([id, n]) => (
          <p key={id}>
            {data.foods.find((f) => f.id === id)?.name} · 消耗 {n} 笔
          </p>
        ))}
    </section>
  );
}
export function WeekPantry({ data, run, start }: Common & { start: string }) {
  const today = useToday(),
    [open, O] = useState(false),
    [manual, M] = useState(false),
    [intake, I] = useState<{ food: Food; row: Shop }>(),
    [link, L] = useState<Shop>(),
    risk = reminders(data, today);
  const plan = weekly(
      data,
      data.recipes,
      data.plans,
      data.records,
      start,
      today,
    ),
    overrides = data.shopping.filter((s) => s.week === start);
  const generated = plan.rows.map(
      (r) =>
        overrides.find((v) => v.key === r.key) ?? {
          ...r,
          id: "",
          bought: false,
          deleted: false,
        },
    ),
    list = [
      ...generated,
      ...overrides.filter((s) => !generated.some((v) => v.key === s.key)),
    ].filter((s) => !s.deleted);
  async function save(row: Shop, change: Partial<Shop>) {
    return db.transaction("rw", db.shopping, async () => {
      const existing = await db.shopping
        .where("[week+key]")
        .equals([start, row.key])
        .first();
      const item = {
        ...row,
        ...existing,
        ...change,
        id: existing?.id || row.id || uid(),
      };
      await db.shopping.put(item);
      return item;
    });
  }
  async function receive(row: Shop, f: Food) {
    const item = await save(row, { foodId: f.id });
    I({ food: f, row: item });
    L(undefined);
  }
  const recommended = data.recipes
    .filter((r) => !r.deleted && data.links.some((l) => l.recipeId === r.id))
    .map((r) => ({ r, needs: requirements(data, r, today) }))
    .map(({ r, needs }) => ({
      r,
      status: adequacy(needs),
      risk: needs.some((n) =>
        n.picks.some((p) => risk.some((b) => b.id === p.batchId)),
      ),
      short: needs.filter((n) => n.reason !== "食材充足").length,
    }))
    .filter(
      (x) =>
        x.risk ||
        x.status === "食材充足" ||
        (x.short === 1 && x.status === "部分食材不足"),
    )
    .sort((a, b) => Number(b.risk) - Number(a.risk));
  return (
    <section className="panel pantry-week">
      <Lists data={data} />
      <div className="board-top">
        <h2>本周食材</h2>
        <button onClick={() => O(true)}>库存检查与买菜清单</button>
      </div>
      {risk.slice(0, 5).map((b) => (
        <p key={b.id}>
          <a href={"#/pantry?id=" + b.foodId}>
            {data.foods.find((f) => f.id === b.foodId)?.name} · {b.place} ·{" "}
            {expiry(b)} {state(b, today, data.settings[0]?.reminderDays)}
          </a>
        </p>
      ))}
      {recommended.length > 0 && (
        <details>
          <summary>优先消耗与菜谱推荐</summary>
          {recommended.slice(0, 10).map((x) => (
            <p key={x.r.id}>
              {x.r.name} · {x.risk ? "优先消耗 · " : ""}
              {x.status}
            </p>
          ))}
        </details>
      )}
      {open && (
        <Dialog title="本周买菜清单" close={() => O(false)}>
          <p>{start} 起 · 按未完成餐次顺序分配库存</p>
          {plan.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
          <div className="actions">
            <button onClick={() => M(true)}>添加采购项目</button>
            <button
              onClick={() =>
                run(
                  () =>
                    navigator.clipboard.writeText(
                      list
                        .map(
                          (r) =>
                            (r.bought ? "☑ " : "□ ") +
                            r.name +
                            " " +
                            (r.quantity ?? "待确认") +
                            " " +
                            r.unit,
                        )
                        .join("\n"),
                    ),
                  "已复制清单",
                )
              }
            >
              复制清单
            </button>
          </div>
          {!list.length && <p>没有待采购项目</p>}
          {[...new Set(list.map((r) => r.category))].map((c) => (
            <section key={c}>
              <h3>{c}</h3>
              {list
                .filter((r) => r.category === c)
                .map((row) => (
                  <div key={row.key} className="list-line">
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={row.bought}
                        onChange={(e) =>
                          run(
                            () => save(row, { bought: e.target.checked }),
                            "采购状态已保存",
                          )
                        }
                      />
                      {row.name} · {row.quantity ?? "待确认"} {row.unit}
                    </label>
                    <div className="actions">
                      <button
                        onClick={() => {
                          const s = prompt(
                            "预计购买数量",
                            String(row.quantity ?? ""),
                          );
                          if (
                            s !== null &&
                            s.trim() &&
                            Number.isFinite(+s) &&
                            +s >= 0
                          )
                            void run(
                              () => save(row, { quantity: +s }),
                              "数量已保存",
                            );
                        }}
                      >
                        改数量
                      </button>
                      <button
                        disabled={!!row.received}
                        onClick={() => {
                          const food = data.foods.find(
                            (f) => f.id === row.foodId && !f.deleted,
                          );
                          if (food)
                            void run(
                              () => receive(row, food),
                              "请确认实际入库信息",
                            );
                          else L(row);
                        }}
                      >
                        {row.received ? "已入库" : "确认入库"}
                      </button>
                      <button
                        onClick={() =>
                          run(() => save(row, { deleted: true }), "项目已移除")
                        }
                      >
                        移除
                      </button>
                    </div>
                  </div>
                ))}
            </section>
          ))}
        </Dialog>
      )}
      {manual && (
        <Dialog title="添加采购项目" close={() => M(false)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                name = val(f, "name"),
                food = data.foods.find((v) => !v.deleted && v.name === name);
              if (
                await run(
                  () =>
                    db.shopping.add({
                      id: uid(),
                      key: uid(),
                      week: start,
                      name,
                      foodId: food?.id,
                      quantity: number(f, "quantity"),
                      unit: val(f, "unit") || food?.unit || "份",
                      category: food?.category ?? "其他",
                      bought: false,
                      deleted: false,
                    }),
                  "已添加",
                )
              )
                M(false);
            }}
          >
            <Input name="name" title="采购名称" required />
            <Input name="quantity" title="预计数量" type="number" min={0} />
            <Input name="unit" title="计量单位" />
            <button>保存项目</button>
          </form>
        </Dialog>
      )}
      {link && (
        <Dialog title="选择入库食材" close={() => L(undefined)}>
          {data.foods
            .filter((f) => !f.deleted)
            .map((f) => (
              <button
                key={f.id}
                onClick={() => run(() => receive(link, f), "请确认实际数量")}
              >
                {f.name}
              </button>
            ))}
          {!data.foods.some((f) => !f.deleted) && <p>请先在食材库新增食材。</p>}
        </Dialog>
      )}
      {intake && (
        <BatchForm
          data={data}
          run={run}
          food={intake.food}
          shop={intake.row}
          close={() => I(undefined)}
        />
      )}
    </section>
  );
}
import { expiry, state } from "./model";
