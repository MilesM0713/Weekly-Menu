import { EditBatch } from "./EditBatch";
import { useEffect, useState } from "react";
import { Carrot, Apple, Fish, Milk, Plus, Package } from "lucide-react";
import { db } from "../db";
import { day, monday } from "../lib/date";
import { now, uid } from "../types";
import { Dialog, Photo, type Common } from "../components/ui";
import {
  categories,
  locations,
  displayStock,
  balance,
  expiry,
  state,
  stock,
  adequacy,
  requirements,
  days,
  type Food,
  type Label,
} from "./model";
import { reverse } from "./ledger";
import { BatchForm, BatchAction, FoodForm, Lists, Input, val } from "./forms";
export function useToday() {
  const [today, set] = useState(day());
  useEffect(() => {
    const refresh = () => set(day()),
      timer = setInterval(refresh, 1000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return today;
}
const opts = (values: string[]) =>
  [...new Set(values)].map((v) => <option key={v}>{v}</option>);
export function reminders(data: Common["data"], today: string) {
  const warn = data.settings[0]?.reminderDays ?? 3;
  return data.batches
    .filter(
      (b) =>
        !b.deleted &&
        balance(data, b) > 0 &&
        data.foods.some((f) => f.id === b.foodId && !f.deleted) &&
        expiry(b) &&
        days(expiry(b)!, today) <= warn,
    )
    .sort((a, b) => expiry(a)!.localeCompare(expiry(b)!));
}
export function PantryPage({ data, run }: Common) {
  const today = useToday(),
    warn = data.settings[0]?.reminderDays ?? 3,
    [id, I] = useState(
      () => new URLSearchParams(location.hash.split("?")[1]).get("id") ?? "",
    ),
    [form, F] = useState(""),
    [q, Q] = useState(""),
    [cat, C] = useState(""),
    [place, P] = useState(""),
    [status, S] = useState(""),
    [inventory, V] = useState(""),
    [sort, T] = useState("到期日期"),
    [cards, G] = useState(true),
    [used, U] = useState(false);
  const [editBatch, E] = useState<string>();
  const all = data.foods.filter((f) => !f.deleted),
    food = all.find((f) => f.id === id);
  const batches = (f: Food) =>
    data.batches
      .filter((b) => b.foodId === f.id && !b.deleted && balance(data, b) > 0)
      .sort((a, b) => (expiry(a) ?? "9999").localeCompare(expiry(b) ?? "9999"));
  const live = data.batches.filter(
    (b) =>
      all.some((f) => f.id === b.foodId) && !b.deleted && balance(data, b) > 0,
  );
  const list = all
    .filter(
      (f) =>
        f.name.includes(q) &&
        (!cat || f.category === cat) &&
        (!place || batches(f).some((b) => b.place === place)) &&
        (!status || batches(f).some((b) => state(b, today, warn) === status)) &&
        (!inventory || stock(data, f) === inventory),
    )
    .sort((a, b) =>
      sort === "食材名称"
        ? a.name.localeCompare(b.name, "zh-CN")
        : sort === "最近入库"
          ? (
              batches(b)
                .map((x) => x.bought)
                .sort()
                .at(-1) ?? ""
            ).localeCompare(
              batches(a)
                .map((x) => x.bought)
                .sort()
                .at(-1) ?? "",
            )
          : ((batches(a)[0] && expiry(batches(a)[0])) || "9999").localeCompare(
              (batches(b)[0] && expiry(batches(b)[0])) || "9999",
            ),
    );
  const close = () => F(""),
    pick = (f: Food) => {
      I(f.id);
      F("");
      U(false);
    };
  const byStatus = (s: string) =>
    live.filter((b) => state(b, today, warn) === s).length;
  return (
    <>
      <Lists data={data} />
      <div className="section-title">
        <div>
          <h1>食材库</h1>
          <p>按批次管理库存和到期日期。</p>
        </div>
        <button className="primary" onClick={() => F("新增")}>
          <Plus />
          新增食材
        </button>
      </div>
      <div className="pantry-metrics">
        {[
          ["在库食材", new Set(live.map((b) => b.foodId)).size],
          ["有效批次", live.length],
          ["今日到期", byStatus("今日到期")],
          ["即将到期", byStatus("即将到期")],
          ["已到期", byStatus("已到期")],
          [
            "库存不足",
            all.filter(
              (f) =>
                stock(data, f) === "库存不足" ||
                (stock(data, f) === "已用完" && (f.low ?? 0) > 0),
            ).length,
          ],
        ].map(([label, n]) => (
          <div className="metric" key={label}>
            <div>
              <small>{label}</small>
              <strong>{n}</strong>
            </div>
          </div>
        ))}
      </div>
      <section className="panel filters">
        <input
          placeholder="搜索食材名称"
          aria-label="搜索食材"
          value={q}
          onChange={(e) => Q(e.target.value)}
        />
        {[
          [cat, C, [...categories, ...all.map((f) => f.category)], "全部分类"],
          [place, P, [...locations, ...live.map((b) => b.place)], "全部位置"],
          [
            status,
            S,
            [
              "已到期",
              "今日到期",
              "即将到期",
              "临近到期",
              "未到期",
              "日期未知",
            ],
            "全部到期状态",
          ],
          [
            inventory,
            V,
            ["有库存", "已用完", "库存不足", "单位待确认"],
            "全部库存状态",
          ],
        ].map(([v, set, items, label]) => (
          <select
            aria-label={String(label)}
            key={String(label)}
            value={String(v)}
            onChange={(e) => (set as typeof C)(e.target.value)}
          >
            <option value="">{String(label)}</option>
            {opts(items as string[])}
          </select>
        ))}
        <select
          aria-label="库存排序"
          value={sort}
          onChange={(e) => T(e.target.value)}
        >
          {opts(["到期日期", "最近入库", "食材名称"])}
        </select>
        <button onClick={() => G(!cards)}>
          {cards ? "列表视图" : "卡片视图"}
        </button>
        <button onClick={() => F("管理")}>分类、位置与单位</button>
      </section>
      <div className={cards ? "recipe-grid" : "pantry-list"}>
        {list.map((f) => {
          const bs = batches(f),
            b = bs[0],
            Icon =
              { 蔬菜: Carrot, 水果: Apple, 水产海鲜: Fish, 奶制品: Milk }[
                f.category
              ] ?? Package;
          return (
            <article className="recipe-card" key={f.id}>
              <button className="recipe-open" onClick={() => pick(f)}>
                {f.photo ? (
                  <Photo photo={f.photo} name={f.name} />
                ) : (
                  <div className="placeholder">
                    <Icon />
                  </div>
                )}
                <div>
                  <small>
                    {f.category} ·{" "}
                    {[...new Set(bs.map((b) => b.place))].join("、") || f.place}
                  </small>
                  <h3>{f.name}</h3>
                  <p>
                    {displayStock(data, f)} · {stock(data, f)}
                  </p>
                  {b && (
                    <small
                      className="expiry"
                      data-state={state(b, today, warn)}
                    >
                      {state(b, today, warn)} {expiry(b)}
                    </small>
                  )}
                </div>
              </button>
            </article>
          );
        })}
      </div>
      {!list.length && (
        <div className="empty">
          <Carrot />
          <h3>{all.length ? "无匹配食材" : "食材库还是空的"}</h3>
          <button onClick={() => F("新增")}>新增食材</button>
        </div>
      )}
      {food && (
        <Dialog
          title={food.name}
          close={() => {
            I("");
            history.replaceState(null, "", "#/pantry");
          }}
        >
          <p>
            {food.category} · {food.place} · {displayStock(data, food)}
          </p>
          <p>
            {food.notes}{" "}
            {food.low !== undefined &&
              "低库存阈值 " + food.low + " " + food.unit}
          </p>
          <div className="actions">
            {[
              "添加库存",
              "手动消耗",
              "库存修正",
              "标记开封",
              "过期丢弃",
              "其他丢弃",
              "编辑",
            ].map((v) => (
              <button key={v} onClick={() => F(v)}>
                {v}
              </button>
            ))}
            <button
              onClick={() =>
                run(
                  () =>
                    db.shopping.add({
                      id: uid(),
                      key: uid(),
                      week: monday(),
                      name: food.name,
                      foodId: food.id,
                      unit: food.unit,
                      category: food.category,
                      bought: false,
                      deleted: false,
                    }),
                  "已加入本周买菜清单",
                )
              }
            >
              加入买菜清单
            </button>
          </div>
          <h3>库存批次</h3>
          <label className="check">
            <input
              type="checkbox"
              checked={used}
              onChange={(e) => U(e.target.checked)}
            />
            显示已用完批次
          </label>
          {data.batches
            .filter(
              (b) =>
                b.foodId === id && !b.deleted && (used || balance(data, b) > 0),
            )
            .map((b) => (
              <div className="list-line" key={b.id}>
                <span>
                  {b.bought} · {b.place}
                  <small>
                    {b.source} {b.expires} {b.opened && " · 开封 " + b.opened}{" "}
                    {b.notes}
                  </small>
                </span>
                <div>
                  {balance(data, b)} / {b.initial} {b.unit}{" "}
                  <button onClick={() => E(b.id)}>修改批次</button>
                  <small className="expiry" data-state={state(b, today, warn)}>
                    {expiry(b) ?? "日期未知"} · {state(b, today, warn)}
                  </small>
                </div>
              </div>
            ))}
          <h3>库存历史</h3>
          {data.moves
            .filter((m) => m.foodId === id)
            .sort((a, b) => b.created.localeCompare(a.created))
            .map((m) => (
              <div className="list-line" key={m.id}>
                <span>
                  {m.kind}　{m.delta > 0 ? "+" : ""}
                  {m.delta} {data.batches.find((b) => b.id === m.batchId)?.unit}
                  <small>
                    {m.date} {m.notes}
                  </small>
                </span>
                {!m.undoOf && !data.moves.some((v) => v.undoOf === m.id) && (
                  <button onClick={() => run(() => reverse(m), "操作已撤销")}>
                    撤销
                  </button>
                )}
              </div>
            ))}
          <h3>关联菜谱</h3>
          {data.recipes
            .filter(
              (r) =>
                !r.deleted &&
                data.links.some((l) => l.foodId === id && l.recipeId === r.id),
            )
            .map((r) => (
              <p key={r.id}>
                {r.name} · {adequacy(requirements(data, r, today))}
              </p>
            ))}
          <button
            className="danger"
            onClick={() => {
              if (confirm("删除此食材并移除封面？批次和历史流水仍保留。"))
                void run(
                  () =>
                    db.foods.update(id, {
                      deleted: true,
                      photo: undefined,
                      updated: now(),
                    }),
                  "食材已删除",
                );
            }}
          >
            删除食材
          </button>
        </Dialog>
      )}
      {(form === "新增" || form === "编辑") && (
        <FoodForm
          data={data}
          run={run}
          food={form === "编辑" ? food : undefined}
          close={close}
        />
      )}
      {editBatch && data.batches.some((b) => b.id === editBatch) && (
        <EditBatch
          data={data}
          run={run}
          batch={data.batches.find((b) => b.id === editBatch)!}
          close={() => E(undefined)}
        />
      )}
      {food && form === "添加库存" && (
        <BatchForm data={data} run={run} food={food} close={close} />
      )}
      {food &&
        ["手动消耗", "库存修正", "标记开封", "过期丢弃", "其他丢弃"].includes(
          form,
        ) && (
          <BatchAction
            data={data}
            run={run}
            food={food}
            action={form}
            close={close}
          />
        )}
      {form === "管理" && (
        <Dialog title="分类、位置与单位" close={close}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const el = e.currentTarget,
                f = new FormData(el),
                kind = val(f, "kind") as Label["kind"],
                name = val(f, "name");
              if (!name) return;
              if (
                await run(async () => {
                  if (
                    data.labels.some((x) => x.kind === kind && x.name === name)
                  )
                    throw Error("名称已存在");
                  await db.labels.add({ id: uid(), kind, name });
                }, "已添加")
              )
                el.reset();
            }}
          >
            <select name="kind">{opts(["分类", "位置", "单位"])}</select>
            <Input name="name" title="名称" required />
            <button>添加</button>
          </form>
          {data.labels.map((l) => (
            <div className="list-line" key={l.id}>
              <span>
                {l.kind} · {l.name}
              </span>
              <button
                onClick={() => {
                  const name = prompt("新名称", l.name)?.trim();
                  if (name)
                    void run(async () => {
                      await db.transaction("rw", db.tables, async () => {
                        if (l.kind === "分类") {
                          await db.foods
                            .filter((f) => f.category === l.name)
                            .modify({ category: name });
                          await db.shopping
                            .filter((s) => s.category === l.name)
                            .modify({ category: name });
                        }
                        if (l.kind === "位置") {
                          await db.foods
                            .filter((f) => f.place === l.name)
                            .modify({ place: name });
                          await db.batches
                            .filter((b) => b.place === l.name)
                            .modify({ place: name });
                        }
                        await db.labels.update(l.id, { name });
                      });
                    }, "名称已更新");
                }}
              >
                改名
              </button>
              <button
                onClick={() =>
                  run(
                    () => db.labels.delete(l.id),
                    "已从选项移除，历史内容保留",
                  )
                }
              >
                移除选项
              </button>
            </div>
          ))}
        </Dialog>
      )}
    </>
  );
}
