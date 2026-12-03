import { useState } from "react";
import { db } from "../db";
import { uid, now } from "../types";
import { day, shift } from "../lib/date";
import { Dialog, type Common } from "../components/ui";
import { type Batch, balance } from "./model";
import { Input, val, number } from "./forms";
import { applyMove, receive, reverse } from "./ledger";
export function EditBatch({
  data,
  run,
  batch,
  close,
}: Common & { batch: Batch; close: () => void }) {
  const [source, S] = useState(batch.source),
    [op] = useState(uid);
  return (
    <Dialog title="修改入库批次" close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget),
            initial = Number(f.get("initial")),
            unit = val(f, "unit"),
            bought = val(f, "bought"),
            life = number(f, "life"),
            produced = val(f, "produced"),
            expires =
              source === "包装到期"
                ? val(f, "expires")
                : source === "未知"
                  ? undefined
                  : shift(source === "生产日期" ? produced : bought, life!);
          const row = {
            ...batch,
            initial,
            unit,
            bought,
            produced,
            life,
            expires,
            source,
            place: val(f, "place"),
            price: number(f, "price"),
            notes: val(f, "notes"),
            updated: now(),
          };
          if (
            await run(
              () =>
                db.transaction("rw", db.tables, async () => {
                  const current = await db.batches.get(batch.id);
                  if (current?.updated !== batch.updated)
                    throw Error("批次已变更，请重新打开");
                  const moves = await db.moves
                    .where("batchId")
                    .equals(batch.id)
                    .toArray();
                  if (unit !== batch.unit) {
                    if (moves.length !== 1 || !moves[0].kind.endsWith("入库"))
                      throw Error(
                        "有流水的批次请保留原单位，另建批次记录不同单位",
                      );
                    await reverse(moves[0]);
                    await db.batches.update(batch.id, {
                      deleted: true,
                      updated: now(),
                    });
                    await receive({ ...row, id: op }, moves[0].kind);
                    return;
                  }
                  const delta = initial - batch.initial;
                  if (delta)
                    await applyMove({
                      id: op,
                      batchId: batch.id,
                      foodId: batch.foodId,
                      delta,
                      kind: "库存修正",
                      date: day(),
                      created: now(),
                      notes: "修订入库数量",
                    });
                  await db.batches.put(row);
                }),
              "批次已保存",
            )
          )
            close();
        }}
      >
        <p>
          当前剩余 {balance(data, batch)} {batch.unit}
        </p>
        <Input
          name="initial"
          title="入库数量"
          type="number"
          value={batch.initial}
          min={0.000001}
          required
        />
        <Input
          name="unit"
          title="入库单位"
          value={batch.unit}
          required
          list="pantry-单位"
        />
        <Input
          title="购买日期"
          type="date"
          name="bought"
          value={batch.bought}
          required
        />
        <Input title="位置" name="place" value={batch.place} required />
        <label>
          到期依据
          <select value={source} onChange={(e) => S(e.target.value)}>
            {["未知", "包装到期", "生产日期", "参考储存"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        {source === "包装到期" && (
          <Input
            name="expires"
            title="包装到期日期"
            type="date"
            value={batch.expires}
            required
          />
        )}
        {source === "生产日期" && (
          <Input
            name="produced"
            title="生产日期"
            type="date"
            value={batch.produced}
            required
          />
        )}
        {["生产日期", "参考储存"].includes(source) && (
          <Input
            name="life"
            title="保存天数"
            type="number"
            value={batch.life}
            min={0}
            required
          />
        )}
        <Input
          title="本批总价"
          name="price"
          type="number"
          value={batch.price}
          min={0}
        />
        <Input title="备注" name="notes" value={batch.notes} />
        <button>保存批次修改</button>
      </form>
    </Dialog>
  );
}
