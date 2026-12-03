import { removeRecord } from "../pantry/ledger";
import { InventoryStats } from "../pantry/Week";
import { useState } from "react";
import {
  Plus,
  ChartNoAxesColumn,
  NotebookPen,
  Pencil,
  Trash2,
} from "lucide-react";
import { type Cooking, meals, type Meal } from "../types";
import { day, monday, shift, short } from "../lib/date";
import { db } from "../db";
import { manual } from "../lib/actions";
import { Dialog, type Common } from "../components/ui";
export function Records({ data, run }: Common) {
  const [edit, setEdit] = useState<Cooking | "new">(),
    [id, setId] = useState(""),
    [date, setDate] = useState(day()),
    [meal, setMeal] = useState(""),
    [notes, setNotes] = useState("");
  const today = day(),
    start = monday(),
    active = data.recipes.filter((r) => !r.deleted),
    sorted = [...data.records].sort(
      (a, b) =>
        b.date.localeCompare(a.date) || b.created.localeCompare(a.created),
    ),
    ranking = new Map<string, { name: string; count: number }>();
  for (const r of sorted) {
    const row = ranking.get(r.recipeId) ?? {
      name: data.recipes.find((x) => x.id === r.recipeId)?.name ?? r.name,
      count: 0,
    };
    row.count++;
    ranking.set(r.recipeId, row);
  }
  const days = Array.from({ length: 30 }, (_, i) => shift(today, i - 29)),
    counts = days.map((d) => sorted.filter((r) => r.date === d).length),
    max = Math.max(1, ...counts);
  function open(r?: Cooking) {
    setId(r?.recipeId ?? active[0]?.id ?? "");
    setDate(r?.date ?? today);
    setMeal(r?.meal ?? "");
    setNotes(r?.notes ?? "");
    setEdit(r ?? "new");
  }
  return (
    <>
      <div className="section-title">
        <div>
          <h1>制作记录与统计</h1>
          <p>回顾每一次下厨。</p>
        </div>
        <button className="primary" onClick={() => open()}>
          <Plus />
          记录制作
        </button>
      </div>
      <div className="stats-four">
        {[
          ["菜谱总数", active.length],
          ["累计制作", sorted.length],
          [
            "本周制作",
            sorted.filter((r) => r.date >= start && r.date <= shift(start, 6))
              .length,
          ],
          [
            "本月制作",
            sorted.filter((r) => r.date.startsWith(today.slice(0, 7))).length,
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
      <div className="stats-grid">
        <section className="panel">
          <h2>
            <ChartNoAxesColumn />近 30 天制作趋势
          </h2>
          <div className="chart" aria-label="每天的制作次数">
            {days.map((d, i) => (
              <div
                tabIndex={0}
                key={d}
                title={d + "：" + counts[i] + " 次"}
                aria-label={d + "：" + counts[i] + " 次"}
                style={{ height: (counts[i] / max) * 95 + 2 + "%" }}
              >
                <span>
                  {short(d)} · {counts[i]} 次
                </span>
              </div>
            ))}
          </div>
          <div className="between">
            <small>{short(days[0])}</small>
            <small>{short(today)}</small>
          </div>
        </section>
        <section className="panel">
          <h2>菜品制作排行</h2>
          {[...ranking.entries()]
            .sort((a, b) => b[1].count - a[1].count)
            .map(([k, r], i) => (
              <div className="list-line" key={k}>
                <span>
                  {i + 1}　{r.name}
                </span>
                <b>{r.count} 次</b>
              </div>
            ))}
          {!ranking.size && <p className="muted">记录制作后即可查看排行。</p>}
        </section>
      </div>
      <section className="panel">
        <h2>
          <NotebookPen />
          最近制作记录
        </h2>
        {sorted.map((r) => (
          <div className="item-row" key={r.id}>
            <div>
              <b>{r.name}</b>
              <small>
                {r.date} · {r.meal ?? "未指定餐次"} · {r.source}
              </small>
              {r.notes && <p>{r.notes}</p>}
            </div>
            <div className="actions">
              <button aria-label={"编辑记录" + r.name} onClick={() => open(r)}>
                <Pencil />
              </button>
              <button
                aria-label={"删除记录" + r.name}
                onClick={() => {
                  if (confirm("删除这条制作记录？相关计划项将恢复为未完成。"))
                    void run(
                      () =>
                        removeRecord(
                          r.id,
                          !data.moves.some((m) => m.cookingId === r.id) ||
                            confirm("同时撤销关联消耗并恢复原批次库存？"),
                        ),
                      "记录已删除",
                    );
                }}
              >
                <Trash2 />
              </button>
            </div>
          </div>
        ))}
        {!sorted.length && <p className="muted">暂无制作记录</p>}
      </section>
      <InventoryStats data={data} />
      {edit && (
        <Dialog
          title={edit === "new" ? "记录制作" : "编辑制作记录"}
          close={() => setEdit(undefined)}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await run(
                  () =>
                    edit === "new"
                      ? manual(
                          active.find((r) => r.id === id)!,
                          date,
                          (meal as Meal) || undefined,
                          notes,
                        )
                      : db.cookingRecords.update(edit.id, {
                          date,
                          meal: (meal as Meal) || undefined,
                          notes,
                        }),
                  "制作记录已保存",
                )
              )
                setEdit(undefined);
            }}
          >
            <label>
              菜品
              <select
                required
                value={id}
                disabled={edit !== "new"}
                onChange={(e) => setId(e.target.value)}
              >
                {edit !== "new" ? (
                  <option value={id}>{edit.name}</option>
                ) : (
                  active.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))
                )}
              </select>
            </label>
            {!active.length && edit === "new" && (
              <p>请先在菜谱库中新建菜谱。</p>
            )}
            <label>
              实际制作日期
              <input
                type="date"
                required
                max={today}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <label>
              制作餐次
              <select value={meal} onChange={(e) => setMeal(e.target.value)}>
                <option value="">未指定</option>
                {meals.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <label>
              备注
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
            <button className="primary" disabled={!id}>
              保存记录
            </button>
          </form>
        </Dialog>
      )}
    </>
  );
}
