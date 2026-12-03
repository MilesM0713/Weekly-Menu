import { useState } from "react";
import { db } from "../db";
import { now, uid } from "../types";
import { day, shift } from "../lib/date";
import { compress } from "../lib/image";
import { Dialog, Photo, type Common } from "../components/ui";
import {
  categories,
  locations,
  units,
  balance,
  expiry,
  state,
  type Food,
  type Batch,
  type Shop,
} from "./model";
import { receive, applyMove } from "./ledger";
export function Input({
  title,
  name,
  value = "",
  type = "text",
  required = false,
  list,
  min,
}: {
  title: string;
  name: string;
  value?: string | number;
  type?: string;
  required?: boolean;
  list?: string;
  min?: number;
}) {
  return (
    <label>
      {title}
      <input
        name={name}
        type={type}
        defaultValue={value}
        required={required}
        list={list}
        min={min}
        step={type === "number" ? (name === "life" ? "1" : "any") : undefined}
      />
    </label>
  );
}
export const val = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
export const number = (f: FormData, k: string) =>
  val(f, k) === "" ? undefined : Number(val(f, k));
export function Lists({ data }: Pick<Common, "data">) {
  return (
    <>
      {[
        ["分类", categories],
        ["位置", locations],
        ["单位", units],
      ].map(([k, base]) => (
        <datalist id={"pantry-" + k} key={String(k)}>
          {[
            ...new Set([
              ...(base as string[]),
              ...data.labels.filter((l) => l.kind === k).map((l) => l.name),
            ]),
          ].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </datalist>
      ))}
    </>
  );
}
type Props = Common & { close: () => void };
export function FoodForm({ data, run, close, food }: Props & { food?: Food }) {
  const [photo, P] = useState(food?.photo),
    [busy, B] = useState(false),
    [id] = useState(() => food?.id ?? uid()),
    [initialBatch] = useState(uid);
  return (
    <Dialog title={food ? "编辑食材" : "新增食材"} close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          B(true);
          if (
            await run(async () => {
              const name = val(f, "name"),
                unit = val(f, "unit");
              if (!name || !unit) throw Error("请填写名称及单位");
              if (
                food &&
                food.unit !== unit &&
                data.batches.some((b) => b.foodId === id) &&
                !confirm(
                  "修改默认单位后，已有批次保留原单位。请确认换算关系及最低库存阈值。继续？",
                )
              )
                throw Error("已取消更改");
              const conversions: Record<string, number> = {};
              for (const line of val(f, "conversions")
                .split("\n")
                .filter(Boolean)) {
                const [u, n] = line.split("=");
                if (
                  !u?.trim() ||
                  !(Number(n) > 0) ||
                  !Number.isFinite(Number(n))
                )
                  throw Error("换算请填写 单位=正数");
                conversions[u.trim()] = Number(n);
              }
              const row: Food = {
                id,
                name,
                category: val(f, "category"),
                unit,
                place: val(f, "place"),
                life: number(f, "life"),
                low: number(f, "low"),
                notes: val(f, "notes"),
                photo,
                photoQuality: data.settings[0]?.quality,
                conversions,
                created: food?.created ?? now(),
                updated: now(),
                deleted: false,
              };
              await db.transaction("rw", db.tables, async () => {
                await db.foods.put(row);
                const n = number(f, "initial");
                if (!food && n) {
                  await receive(
                    {
                      id: initialBatch,
                      foodId: id,
                      initial: n,
                      unit,
                      bought: day(),
                      source: row.life !== undefined ? "参考储存" : "未知",
                      expires:
                        row.life !== undefined
                          ? shift(day(), row.life)
                          : undefined,
                      life: row.life,
                      place: row.place,
                      created: now(),
                      updated: now(),
                      notes: "初始库存",
                      deleted: false,
                    },
                    "手动入库",
                  );
                }
              });
            }, "食材已保存")
          )
            close();
          B(false);
        }}
      >
        <Input title="食材名称" name="name" value={food?.name} required />
        <div className="fields">
          <Input
            title="默认单位"
            name="unit"
            value={food?.unit ?? "g"}
            list="pantry-单位"
            required
          />
          <Input
            title="分类"
            name="category"
            value={food?.category ?? "其他"}
            list="pantry-分类"
            required
          />
          <Input
            title="默认位置"
            name="place"
            value={food?.place ?? "冰箱冷藏"}
            list="pantry-位置"
            required
          />
        </div>
        {!food && (
          <Input title="初始库存" name="initial" type="number" min={0} />
        )}
        <Input
          title="低库存阈值"
          name="low"
          type="number"
          min={0}
          value={food?.low}
        />
        <Input
          title="参考储存天数"
          name="life"
          type="number"
          min={0}
          value={food?.life}
        />
        <label>
          换算关系（每行一个，如 盒=6，表示一盒等于六个默认单位）
          <textarea
            name="conversions"
            defaultValue={Object.entries(food?.conversions ?? {})
              .map(([u, n]) => u + "=" + n)
              .join("\n")}
          />
        </label>
        <Input title="备注" name="notes" value={food?.notes} />
        <label>
          食材照片
          <input
            type="file"
            accept="image/*"
            disabled={busy}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) {
                B(true);
                await run(
                  async () =>
                    P(await compress(file, data.settings[0]?.quality)),
                  "照片已处理",
                );
                B(false);
              }
            }}
          />
        </label>
        {photo && (
          <div className="cover-edit">
            <Photo photo={photo} name="食材照片" />
            <button type="button" onClick={() => P(undefined)}>
              移除照片
            </button>
          </div>
        )}
        <button className="primary" disabled={busy}>
          保存食材
        </button>
      </form>
    </Dialog>
  );
}
export function BatchForm({
  data,
  run,
  food,
  close,
  shop,
}: Props & { food: Food; shop?: Shop }) {
  const [source, S] = useState(food.life !== undefined ? "参考储存" : "未知"),
    [id] = useState(uid),
    [busy, B] = useState(false);
  return (
    <Dialog title={"入库 · " + food.name} close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget),
            bought = val(f, "bought"),
            life = number(f, "life"),
            produced = val(f, "produced");
          const b: Batch = {
            id,
            foodId: food.id,
            initial: Number(f.get("amount")),
            unit: val(f, "unit"),
            bought,
            produced,
            life,
            source,
            expires:
              source === "包装到期"
                ? val(f, "expires")
                : life !== undefined && source !== "未知"
                  ? shift(source === "生产日期" ? produced : bought, life)
                  : undefined,
            place: val(f, "place"),
            price: number(f, "price"),
            notes: val(f, "notes"),
            created: now(),
            updated: now(),
            deleted: false,
          };
          B(true);
          if (
            await run(
              () =>
                receive(b, val(f, "kind") as "购买入库" | "手动入库", shop?.id),
              "库存已增加",
            )
          )
            close();
          B(false);
        }}
      >
        <Input
          title="实际入库数量"
          name="amount"
          type="number"
          required
          min={0.000001}
          value={shop?.quantity}
        />
        <Input
          title="计量单位"
          name="unit"
          list="pantry-单位"
          value={shop?.unit ?? food.unit}
          required
        />
        <Input
          title="购买或入库日期"
          name="bought"
          type="date"
          value={day()}
          required
        />
        <Input
          title="存储位置"
          name="place"
          list="pantry-位置"
          value={food.place}
          required
        />
        <label>
          操作类型
          <select name="kind">
            <option>购买入库</option>
            <option>手动入库</option>
          </select>
        </label>
        <label>
          到期日期来源
          <select value={source} onChange={(e) => S(e.target.value)}>
            {["未知", "包装到期", "生产日期", "参考储存"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        {source === "包装到期" && (
          <Input title="包装到期日期" name="expires" type="date" required />
        )}
        {source === "生产日期" && (
          <Input title="生产日期" name="produced" type="date" required />
        )}
        {["生产日期", "参考储存"].includes(source) && (
          <Input
            title="保存天数"
            name="life"
            type="number"
            min={0}
            required
            value={food.life}
          />
        )}
        <Input
          title="本批总价（元，可留空）"
          name="price"
          type="number"
          min={0}
        />
        <Input title="备注" name="notes" />
        <button className="primary" disabled={busy}>
          确认入库
        </button>
      </form>
    </Dialog>
  );
}
export function BatchAction({
  data,
  run,
  food,
  close,
  action,
}: Props & { food: Food; action: string }) {
  const batches = data.batches
    .filter(
      (b) =>
        b.foodId === food.id &&
        !b.deleted &&
        (action === "库存修正" || balance(data, b) > 0),
    )
    .sort(
      (a, b) =>
        (expiry(a) ?? "9999").localeCompare(expiry(b) ?? "9999") ||
        a.bought.localeCompare(b.bought),
    );
  const [id, I] = useState(
      () =>
        batches.find((b) => !expiry(b) || expiry(b)! >= day())?.id ??
        (action === "手动消耗" ? "" : (batches[0]?.id ?? "")),
    ),
    [op] = useState(uid);
  const b = batches.find((b) => b.id === id);
  return (
    <Dialog title={action + " · " + food.name} close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!b) return;
          const f = new FormData(e.currentTarget);
          if (
            await run(async () => {
              if (action === "标记开封") {
                await db.batches.update(id, {
                  opened: val(f, "opened"),
                  openDays: number(f, "life"),
                  updated: now(),
                });
                return;
              }
              await db.transaction("rw", db.batches, db.moves, async () => {
                const current = balance(
                    {
                      ...data,
                      moves: await db.moves
                        .where("batchId")
                        .equals(id)
                        .toArray(),
                    },
                    b,
                  ),
                  amount = Number(f.get("amount"));
                await applyMove({
                  id: op,
                  foodId: food.id,
                  batchId: b.id,
                  delta: action === "库存修正" ? amount - current : -amount,
                  kind: action as "库存修正",
                  notes: val(f, "notes"),
                  created: now(),
                  date: day(),
                });
              });
            }, "批次已更新")
          )
            close();
        }}
      >
        <label>
          实际批次
          <select required value={id} onChange={(e) => I(e.target.value)}>
            <option value="">选择批次</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.bought} · {b.place} · {balance(data, b)} {b.unit} ·{" "}
                {expiry(b) ?? "未知日期"} {state(b, day())}
              </option>
            ))}
          </select>
        </label>
        {action === "标记开封" ? (
          <>
            <Input
              name="opened"
              title="开封日期"
              type="date"
              required
              value={day()}
            />
            <Input name="life" title="开封后保存天数" type="number" min={0} />
          </>
        ) : (
          <Input
            name="amount"
            title={action === "库存修正" ? "修正后数量" : "本次数量"}
            type="number"
            required
            min={action === "库存修正" ? 0 : 0.000001}
          />
        )}
        <Input name="notes" title="备注" />
        <button disabled={!b}>确认{action}</button>
      </form>
    </Dialog>
  );
}
