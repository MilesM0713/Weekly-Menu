import { db } from "../db";
import { uid, now } from "../types";
import { day } from "../lib/date";
import {
  extra,
  balance,
  round,
  type Pantry,
  type Move,
  type Batch,
} from "./model";
export async function readPantry(source = db): Promise<Pantry> {
  return Object.fromEntries(
    await Promise.all(
      extra.map(async (t) => [t, await source.table(t).toArray()]),
    ),
  ) as unknown as Pantry;
}
export async function applyMove(m: Move) {
  return db.transaction("rw", db.batches, db.moves, async () => {
    if (await db.moves.get(m.id)) return;
    const b = await db.batches.get(m.batchId);
    if (
      !b ||
      b.deleted ||
      b.foodId !== m.foodId ||
      !Number.isFinite(m.delta) ||
      !m.delta
    )
      throw Error("批次或数量无效");
    const moves = await db.moves.where("batchId").equals(b.id).toArray();
    if (m.undoOf && moves.some((v) => v.undoOf === m.undoOf)) return;
    if (round(moves.reduce((n, r) => n + r.delta, 0) + m.delta) < 0)
      throw Error("批次剩余数量不足，请调整数量");
    await db.moves.add(m);
  });
}
export async function receive(
  b: Batch,
  kind: Move["kind"] = "购买入库",
  shopId?: string,
) {
  return db.transaction(
    "rw",
    db.foods,
    db.moves,
    db.batches,
    db.shopping,
    async () => {
      if (await db.batches.get(b.id)) return;
      if (
        !Number.isFinite(b.initial) ||
        b.initial <= 0 ||
        !b.unit.trim() ||
        !(await db.foods.get(b.foodId)) ||
        (b.price !== undefined && (!Number.isFinite(b.price) || b.price < 0))
      )
        throw Error("请检查食材、入库数量和价格");
      if (shopId) {
        const row = await db.shopping.get(shopId);
        if (!row || row.received) throw Error("此采购项目已入库");
        await db.shopping.update(shopId, { received: b.id, bought: true });
      }
      await db.batches.add(b);
      await applyMove({
        id: uid(),
        foodId: b.foodId,
        batchId: b.id,
        kind,
        delta: b.initial,
        created: now(),
        date: b.bought,
        notes: b.notes,
      });
    },
  );
}
export async function reverse(m: Move) {
  if (m.undoOf) throw Error("请选择原始流水");
  await applyMove({
    id: uid(),
    foodId: m.foodId,
    batchId: m.batchId,
    delta: -m.delta,
    kind: "撤销操作",
    created: now(),
    date: day(),
    notes: m.notes,
    undoOf: m.id,
  });
}
export async function removeRecord(id: string, undo = true) {
  await db.transaction(
    "rw",
    db.moves,
    db.batches,
    db.cookingRecords,
    async () => {
      if (undo) {
        for (const m of await db.moves.where("cookingId").equals(id).toArray())
          await reverse(m);
      }
      await db.cookingRecords.delete(id);
    },
  );
}
export type Usage = { batchId: string; amount: number }[];
export async function deduct(record: string, usage: Usage) {
  if (await db.moves.where("cookingId").equals(record).count()) return;
  for (const u of usage) {
    const b = await db.batches.get(u.batchId);
    if (!b || u.amount < 0 || !Number.isFinite(u.amount))
      throw Error("消耗数量无效");
    if (u.amount)
      await applyMove({
        id: uid(),
        batchId: b.id,
        foodId: b.foodId,
        delta: -u.amount,
        created: now(),
        date: day(),
        kind: "菜谱制作消耗",
        cookingId: record,
        notes: "",
      });
  }
}
export { balance };
