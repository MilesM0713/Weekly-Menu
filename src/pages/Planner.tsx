import { useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Copy,
  Plus,
  Sunrise,
  Sun,
  Moon,
  Check,
  CheckCheck,
  ClipboardList,
  BookOpen,
  Utensils,
  ArrowUp,
  ArrowDown,
  Replace,
  Trash2,
  Search,
} from "lucide-react";
import { meals, type Meal } from "../types";
import { day, local, monday, shift, short, week, weekdays } from "../lib/date";
import { addItem, changeItem, complete, copyWeek } from "../lib/actions";
import { Dialog, type Common } from "../components/ui";
import { matches, RecipeEditor } from "./Recipes";
import { WeekPantry } from "../pantry/Week";
import { db } from "../db";
const icons = [Sunrise, Sun, Moon];
export function Planner({ data, run }: Common) {
  const today = day(),
    [start, setStart] = useState(() => monday()),
    [slot, setSlot] = useState<{ date: string; meal: Meal }>(),
    [q, setQ] = useState(""),
    [replace, setReplace] = useState(""),
    [create, setCreate] = useState(false);
  const dates = week(start),
    plans = data.plans.filter((p) => dates.includes(p.date)),
    count = plans.length,
    items = plans.flatMap((p) => p.items),
    done = new Set(data.records.map((r) => r.itemId)),
    made = items.filter((i) => done.has(i.id)).length,
    selected = plans.find((p) => p.date === slot?.date && p.meal === slot.meal);
  const name = (id: string) =>
    data.recipes.find((r) => r.id === id)?.name ?? "历史菜谱";
  function open(date: string, meal: Meal) {
    setSlot({ date, meal });
    setQ("");
    setReplace("");
  }
  const range = (s: string) => {
    const d = local(s);
    return d.getMonth() + 1 + "月" + d.getDate() + "日";
  };
  return (
    <>
      <section className="hero">
        <div>
          <div className="hero-date">
            <CalendarDays size={15} />
            {today.replace("-", "年").replace("-", "月")}日 ·{" "}
            {weekdays[(local(today).getDay() + 6) % 7]}
          </div>
          <h1>每周饮食计划</h1>
          <p>安排一周三餐，记录日常好味道。</p>
        </div>
      </section>
      <div className="metrics">
        {[
          {
            icon: CalendarDays,
            label: "已安排餐次",
            value: count,
            unit: "/ 21 餐",
            style: "sage",
          },
          {
            icon: CheckCheck,
            label: "已制作菜品",
            value: made,
            unit: "道",
            style: "clay",
          },
          {
            icon: BookOpen,
            label: "我的菜谱",
            value: data.recipes.filter((r) => !r.deleted).length,
            unit: "道",
            style: "sand",
          },
        ].map(({ icon: Icon, label, value, unit, style }) => (
          <div className="metric" key={label}>
            <div className={"metric-icon " + style}>
              <Icon />
            </div>
            <div>
              <div className="metric-label">{label}</div>
              <strong>{value}</strong>
              <small>{unit}</small>
            </div>
          </div>
        ))}
      </div>
      <WeekPantry data={data} run={run} start={start} />
      <section className="board panel">
        <div className="board-top">
          <div className="board-title">
            <span className="section-icon">
              <ClipboardList />
            </span>
            <h2>一周餐单</h2>
          </div>
          <button
            onClick={() =>
              run(async () => {
                if (!(await copyWeek(start))) {
                  if (
                    !confirm(
                      "目标周已有安排，确认用上一周餐单替换？已有制作记录将保留。",
                    )
                  )
                    throw Error("已取消复制");
                  await copyWeek(start, true);
                }
              }, "餐单已复制")
            }
          >
            <Copy />
            复制上周计划
          </button>
        </div>
        <div className="calendar-toolbar">
          <div className="week-switch">
            <button
              aria-label="上一周"
              onClick={() => setStart(shift(start, -7))}
            >
              <ChevronLeft />
            </button>
            <strong>
              {local(start).getFullYear()}年 {range(start)} —{" "}
              {start.slice(0, 4) !== dates[6].slice(0, 4)
                ? dates[6].slice(0, 4) + "年 "
                : ""}
              {range(dates[6])}
            </strong>
            <button
              aria-label="下一周"
              onClick={() => setStart(shift(start, 7))}
            >
              <ChevronRight />
            </button>
          </div>
          <div className="seg">
            <button
              className={start === monday() ? "selected" : ""}
              onClick={() => setStart(monday())}
            >
              本周
            </button>
            <button
              className={start === shift(monday(), 7) ? "selected" : ""}
              onClick={() => setStart(shift(monday(), 7))}
            >
              下周
            </button>
          </div>
        </div>
        <div className="calendar">
          <div className="corner">餐次</div>
          {meals.map((m, i) => {
            const Icon = icons[i];
            return (
              <div
                className={"meal-label m" + i}
                style={{ gridRow: i + 2, gridColumn: 1 }}
                key={m}
              >
                <Icon />
                {m}
              </div>
            );
          })}
          {dates.map((d, j) => (
            <div className={"day-col " + (d === today ? "today" : "")} key={d}>
              <div
                className="day-head"
                style={{ gridColumn: j + 2, gridRow: 1 }}
                title={d}
              >
                {weekdays[j]} <strong>{short(d)}</strong>
                {d === today && <small>今天</small>}
              </div>
              {meals.map((m, i) => {
                const p = plans.find((p) => p.date === d && p.meal === m),
                  n = p?.items.filter((x) => done.has(x.id)).length ?? 0;
                return (
                  <div
                    key={m}
                    className="slot"
                    style={{ gridColumn: j + 2, gridRow: i + 2 }}
                  >
                    <span className={"mobile-meal m" + i}>{m}</span>
                    <button
                      className={p ? "filled" : "add-slot"}
                      data-status={
                        p &&
                        (n === 0
                          ? "planned"
                          : n === p.items.length
                            ? "done"
                            : "partial")
                      }
                      aria-label={d + " " + m + " 安排菜品"}
                      onClick={() => open(d, m)}
                    >
                      {p ? (
                        <>
                          {p.items.map((x) => (
                            <span key={x.id}>
                              {done.has(x.id) && <Check size={12} />}{" "}
                              {name(x.recipeId)}
                            </span>
                          ))}
                          <small>
                            {n === 0
                              ? "已安排"
                              : n === p.items.length
                                ? "已完成"
                                : "部分完成"}
                          </small>
                        </>
                      ) : (
                        <>
                          <Plus size={15} />
                          安排
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="legend">
          {["未安排", "已安排", "部分完成", "已完成"].map((v, i) => (
            <span key={v}>
              <i className={"dot d" + i} />
              {v}
            </span>
          ))}
        </div>
      </section>
      {slot && (
        <Dialog
          title={slot.date + " · " + slot.meal}
          close={() => setSlot(undefined)}
        >
          {selected && (
            <>
              <h3>本餐菜品</h3>
              {selected.items.map((x, i) => (
                <div className="item-row" key={x.id}>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={done.has(x.id)}
                      onChange={(e) =>
                        run(
                          () => complete(selected.id, e.target.checked, x.id),
                          "制作状态已更新",
                        )
                      }
                    />
                    {name(x.recipeId)}
                  </label>
                  <label>
                    份数
                    <input
                      aria-label="计划制作份数"
                      style={{ width: "5em" }}
                      type="number"
                      min=".01"
                      step="any"
                      defaultValue={x.servings ?? 1}
                      onBlur={(e) => {
                        const n = Number(e.target.value);
                        if (n > 0 && n !== (x.servings ?? 1))
                          void run(
                            () =>
                              db.mealPlans.update(selected.id, (p) => {
                                const item = p.items.find((v) => v.id === x.id);
                                if (item) item.servings = n;
                              }),
                            "份数已保存",
                          );
                      }}
                    />
                  </label>
                  <div className="actions">
                    {(["up", "down", "replace", "remove"] as const).map(
                      (op, j) => {
                        const Icon = [ArrowUp, ArrowDown, Replace, Trash2][j];
                        return (
                          <button
                            key={op}
                            aria-label={
                              ["上移", "下移", "更换", "移除"][j] +
                              name(x.recipeId)
                            }
                            disabled={
                              (op === "up" && i === 0) ||
                              (op === "down" && i === selected.items.length - 1)
                            }
                            onClick={() =>
                              op === "replace"
                                ? setReplace(x.id)
                                : run(
                                    () => changeItem(selected.id, x.id, op),
                                    "餐单已更新",
                                  )
                            }
                          >
                            <Icon />
                          </button>
                        );
                      },
                    )}
                  </div>
                </div>
              ))}
              <button
                onClick={() =>
                  run(() => complete(selected.id, true), "整餐已完成")
                }
              >
                <CheckCheck />
                整餐标记完成
              </button>
            </>
          )}
          <h3>{replace ? "选择替换菜品" : "添加菜品"}</h3>
          <label className="search">
            <Search />
            <input
              placeholder="搜索菜名、分类或食材"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          {data.recipes
            .filter((r) => !r.deleted && matches(r, q))
            .map((r) => (
              <button
                key={r.id}
                className="pick"
                onClick={async () => {
                  if (
                    await run(
                      () =>
                        replace && selected
                          ? changeItem(selected.id, replace, "replace", r.id)
                          : addItem(slot.date, slot.meal, r.id),
                      replace ? "菜品已更换" : "已添加菜品",
                    )
                  )
                    setReplace("");
                }}
              >
                <span>
                  {r.name}
                  <small>
                    {r.category} · {r.minutes} 分钟
                  </small>
                </span>
                <Plus />
              </button>
            ))}
          {!data.recipes.some((r) => !r.deleted && matches(r, q)) && (
            <div className="empty">
              <Utensils />
              <p>没有可选菜谱</p>
              <button onClick={() => setCreate(true)}>新建菜谱</button>
            </div>
          )}
        </Dialog>
      )}
      {create && (
        <RecipeEditor data={data} run={run} close={() => setCreate(false)} />
      )}
    </>
  );
}
