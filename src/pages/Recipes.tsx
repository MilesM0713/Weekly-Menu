import { RecipeLinks } from "../pantry/Cooking";
import { useState } from "react";
import {
  Plus,
  Search,
  Heart,
  Clock,
  BookOpen,
  Camera,
  ImagePlus,
} from "lucide-react";
import { db } from "../db";
import {
  meals,
  levels,
  uid,
  now,
  type Ingredient,
  type Recipe,
  type Meal,
} from "../types";
import { compress } from "../lib/image";
import { sizeText } from "../lib/imageCodec";
import { day } from "../lib/date";
import { addItem, manual } from "../lib/actions";
import { Dialog, Photo, type Common } from "../components/ui";
export const matches = (r: Recipe, q: string) =>
  [r.name, r.category, ...r.ingredients.map((i) => i.name)].some((v) =>
    v.toLowerCase().includes(q.trim().toLowerCase()),
  );
const toLines = (a: Ingredient[]) =>
  a.map((i) => [i.name, i.amount].join("｜")).join("\n");
const fromLines = (s: string) =>
  s
    .split("\n")
    .filter((v) => v.trim())
    .map((line) => {
      const [name, ...amount] = line.trim().split(/[｜|]/);
      return { name: name.trim(), amount: amount.join("｜").trim() };
    });
function blank(): Recipe {
  return {
    id: uid(),
    name: "",
    category: "其他",
    meals: [],
    ingredients: [],
    seasonings: [],
    steps: [],
    minutes: 15,
    difficulty: "简单",
    notes: "",
    favorite: false,
    created: now(),
    updated: now(),
    deleted: false,
  };
}
export function RecipeEditor({
  data,
  run,
  initial,
  close,
}: { initial?: Recipe; close: () => void } & Common) {
  const [r, set] = useState<Recipe>(() => initial ?? blank()),
    [food, setFood] = useState(toLines(r.ingredients)),
    [spice, setSpice] = useState(toLines(r.seasonings)),
    [steps, setSteps] = useState(r.steps.join("\n")),
    [busy, setBusy] = useState(false),
    [progress, setProgress] = useState("");
  function field<setCat extends keyof Recipe>(k: setCat, v: Recipe[setCat]) {
    set((prev) => ({ ...prev, [k]: v }));
  }
  async function select(file?: File) {
    if (!file) return;
    setBusy(true);
    setProgress("正在读取图片…");
    const quality = data.settings[0]?.quality ?? "标准";
    const success = await run(async () => {
      await file.slice(0, 16).arrayBuffer();
      setProgress("正在压缩图片…");
      const photo = await compress(file, quality);
      set((prev) => ({ ...prev, photo, photoQuality: quality }));
      setProgress(
        "压缩完成 · " +
          sizeText(file.size) +
          " → " +
          sizeText(photo.size) +
          "，节省 " +
          Math.max(0, Math.round((1 - photo.size / file.size) * 100)) +
          "%",
      );
    }, "照片已处理");
    if (!success) setProgress("压缩失败，原照片已保留");
    setBusy(false);
  }
  return (
    <Dialog title={initial ? "编辑菜谱" : "新建菜谱"} close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!r.name.trim()) return;
          if (
            initial?.photo &&
            initial.photo !== r.photo &&
            !confirm(
              "保存后会替换或移除旧照片。如需保留原照片，请先导出备份。继续保存？",
            )
          )
            return;
          setBusy(true);
          if (
            await run(async () => {
              await db.recipes.put({
                ...r,
                name: r.name.trim(),
                updated: now(),
                ingredients: fromLines(food),
                seasonings: fromLines(spice),
                steps: steps
                  .split("\n")
                  .map((s) => s.trim())
                  .filter(Boolean),
              });
            }, "菜谱已保存")
          )
            close();
          else setBusy(false);
        }}
      >
        <label>
          菜品名称
          <input
            required
            autoFocus
            value={r.name}
            onChange={(e) => field("name", e.target.value)}
            placeholder="例如：香菇炒青菜"
          />
        </label>
        <div className="cover-edit">
          <Photo photo={r.photo} name={r.name} />
          <div className="actions">
            <label className="btn file">
              <ImagePlus />
              选择照片
              <input
                type="file"
                accept="image/*"
                disabled={busy}
                onChange={(e) => select(e.target.files?.[0])}
              />
            </label>
            <label className="btn file">
              <Camera />
              拍照
              <input
                type="file"
                accept="image/*"
                capture="environment"
                disabled={busy}
                onChange={(e) => select(e.target.files?.[0])}
              />
            </label>
            {r.photo && (
              <button type="button" onClick={() => field("photo", undefined)}>
                移除照片
              </button>
            )}
          </div>
        </div>
        <div className="fields">
          {progress && <p role="status">{progress}</p>}
          <label>
            分类
            <select
              value={r.category}
              onChange={(e) => field("category", e.target.value)}
            >
              {data.categories.map((c) => (
                <option key={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          <label>
            难度
            <select
              value={r.difficulty}
              onChange={(e) =>
                field("difficulty", e.target.value as Recipe["difficulty"])
              }
            >
              {levels.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
          <label>
            耗时（分钟）
            <input
              type="number"
              min="0"
              max="99999"
              required
              value={r.minutes}
              onChange={(e) => field("minutes", +e.target.value)}
            />
          </label>
        </div>
        <fieldset>
          <legend>适用餐次</legend>
          {meals.map((m) => (
            <label className="check" key={m}>
              <input
                type="checkbox"
                checked={r.meals.includes(m)}
                onChange={(e) =>
                  field(
                    "meals",
                    e.target.checked
                      ? [...r.meals, m]
                      : r.meals.filter((v) => v !== m),
                  )
                }
              />
              {m}
            </label>
          ))}
        </fieldset>
        <label>
          食材及用量
          <textarea
            value={food}
            onChange={(e) => setFood(e.target.value)}
            placeholder="每行一项，例如：青菜｜200 克"
          />
        </label>
        <label>
          调料及用量
          <textarea
            value={spice}
            onChange={(e) => setSpice(e.target.value)}
            placeholder="例如：盐｜2 克"
          />
        </label>
        <label>
          制作步骤
          <textarea
            value={steps}
            onChange={(e) => setSteps(e.target.value)}
            placeholder="每行一个步骤"
          />
        </label>
        <label>
          个人备注
          <textarea
            value={r.notes}
            onChange={(e) => field("notes", e.target.value)}
          />
        </label>
        <button className="primary" disabled={busy}>
          {busy ? "处理中…" : "保存菜谱"}
        </button>
      </form>
    </Dialog>
  );
}
export function Recipes({ data, run }: Common) {
  const [q, setQ] = useState(""),
    [category, setCategory] = useState(""),
    [meal, setMeal] = useState(""),
    [sort, setSort] = useState("创建时间"),
    [fav, setFav] = useState(false),
    [edit, setEdit] = useState<Recipe | "new">(),
    [detail, setDetail] = useState(""),
    [history, setHistory] = useState(false),
    [date, setDate] = useState(day()),
    [target, setTarget] = useState<Meal>("晚餐"),
    [cat, setCat] = useState<string | null>(null);
  const historyByRecipe = new Map<string, typeof data.records>();
  for (const record of [...data.records].sort(
    (a, b) =>
      b.date.localeCompare(a.date) || b.created.localeCompare(a.created),
  )) {
    const group = historyByRecipe.get(record.recipeId) ?? [];
    group.push(record);
    historyByRecipe.set(record.recipeId, group);
  }
  const records = (id: string) => historyByRecipe.get(id) ?? [];
  const list = data.recipes
    .filter(
      (r) =>
        !r.deleted &&
        matches(r, q) &&
        (!category || r.category === category) &&
        (!meal || r.meals.includes(meal as Meal)) &&
        (!fav || r.favorite),
    )
    .sort((a, b) =>
      sort === "制作次数"
        ? records(b.id).length - records(a.id).length
        : sort === "最近制作"
          ? (records(b.id)[0]?.date ?? "").localeCompare(
              records(a.id)[0]?.date ?? "",
            )
          : b.created.localeCompare(a.created),
    );
  const r = data.recipes.find((v) => v.id === detail && !v.deleted);
  return (
    <>
      <div className="section-title">
        <div>
          <h1>菜谱库</h1>
          <p>收藏和整理自己的拿手菜。</p>
        </div>
        <button className="primary" onClick={() => setEdit("new")}>
          <Plus />
          新建菜谱
        </button>
      </div>
      <section className="panel">
        <div className="filters">
          <label className="search">
            <Search />
            <input
              aria-label="搜索菜谱"
              placeholder="搜索菜名、分类或食材"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <select
            aria-label="分类筛选"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">全部分类</option>
            {data.categories.map((c) => (
              <option key={c.id}>{c.name}</option>
            ))}
          </select>
          <select
            aria-label="餐次筛选"
            value={meal}
            onChange={(e) => setMeal(e.target.value)}
          >
            <option value="">全部餐次</option>
            {meals.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          <select
            aria-label="排序"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            {["创建时间", "制作次数", "最近制作"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          <button aria-pressed={fav} onClick={() => setFav(!fav)}>
            <Heart fill={fav ? "currentColor" : "none"} />
            收藏
          </button>
          <button onClick={() => setCat("")}>添加分类</button>
        </div>
      </section>
      <div className="recipe-grid">
        {list.map((v) => (
          <article className="recipe-card" key={v.id}>
            <button
              className="recipe-open"
              onClick={() => {
                setDetail(v.id);
                setHistory(false);
              }}
            >
              <Photo photo={v.photo} name={v.name} />
              <div>
                <small>{v.category}</small>
                <h3>{v.name}</h3>
                <span>
                  <Clock size={14} /> {v.minutes} 分钟 · {v.difficulty} · 制作{" "}
                  {records(v.id).length} 次
                </span>
              </div>
            </button>
            <button
              className="heart"
              aria-label={"收藏" + v.name}
              onClick={() =>
                run(
                  () =>
                    db.recipes.update(v.id, {
                      favorite: !v.favorite,
                      updated: now(),
                    }),
                  "收藏已更新",
                )
              }
            >
              <Heart fill={v.favorite ? "currentColor" : "none"} />
            </button>
          </article>
        ))}
      </div>
      {!list.length && (
        <section className="empty">
          <BookOpen />
          <h3>
            {data.recipes.some((r) => !r.deleted)
              ? "没有匹配的菜谱"
              : "菜谱库还是空的"}
          </h3>
          <p>添加菜谱后，就可以为每一餐安排菜品。</p>
          <button onClick={() => setEdit("new")}>
            <Plus />
            新建菜谱
          </button>
        </section>
      )}
      {r && (
        <Dialog title={r.name} close={() => setDetail("")}>
          <div className="detail-cover">
            <Photo photo={r.photo} name={r.name} />
          </div>
          <p>
            {[r.category, r.difficulty, r.minutes + " 分钟", ...r.meals].join(
              " · ",
            )}
          </p>
          <p>
            累计制作 {records(r.id).length} 次　最近制作{" "}
            {records(r.id)[0]?.date ?? "暂无"}
          </p>
          {[
            ["食材", r.ingredients],
            ["调料", r.seasonings],
          ].map(([k, v]) => (
            <section key={String(k)}>
              <h3>{String(k)}</h3>
              {(v as Ingredient[]).map((i, n) => (
                <p key={n}>
                  {i.name}　{i.amount}
                </p>
              ))}
              {!v.length && "暂无"}
            </section>
          ))}
          <RecipeLinks data={data} run={run} recipe={r} />
          <h3>制作步骤</h3>
          <ol>
            {r.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
          <h3>个人备注</h3>
          <p>{r.notes || "暂无"}</p>
          <div className="actions">
            <button onClick={() => setEdit(r)}>编辑菜谱</button>
            <button
              onClick={() => run(() => manual(r, day()), "已记录制作一次")}
            >
              记录制作一次
            </button>
            <button onClick={() => setHistory(!history)}>历史制作记录</button>
            <button
              className="danger"
              onClick={async () => {
                if (
                  confirm(
                    "删除菜谱及封面？请先备份需要保留的照片。历史计划与制作记录会保留。",
                  ) &&
                  (await run(
                    () =>
                      db.recipes.update(r.id, {
                        deleted: true,
                        photo: undefined,
                        updated: now(),
                      }),
                    "菜谱已删除",
                  ))
                )
                  setDetail("");
              }}
            >
              删除菜谱
            </button>
          </div>
          {history && (
            <div>
              {records(r.id).map((x) => (
                <p key={x.id}>
                  {x.date} · {x.meal ?? "未指定餐次"} · {x.source}
                </p>
              ))}
              {!records(r.id).length && "暂无制作记录"}
            </div>
          )}
          <h3>添加至饮食计划</h3>
          <form
            className="actions"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => addItem(date, target, r.id), "已添加至计划");
            }}
          >
            <input
              required
              aria-label="计划日期"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
            <select
              aria-label="计划餐次"
              value={target}
              onChange={(e) => setTarget(e.target.value as Meal)}
            >
              {meals.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            <button>添加至计划</button>
          </form>
        </Dialog>
      )}
      {edit && (
        <RecipeEditor
          data={data}
          run={run}
          initial={edit === "new" ? undefined : edit}
          close={() => setEdit(undefined)}
        />
      )}
      {cat !== null && (
        <Dialog title="自定义分类" close={() => setCat(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                cat.trim() &&
                (await run(
                  () => db.categories.add({ id: uid(), name: cat.trim() }),
                  "分类已添加",
                ))
              )
                setCat(null);
            }}
          >
            <label>
              分类名称
              <input
                required
                value={cat}
                onChange={(e) => setCat(e.target.value)}
              />
            </label>
            <button className="primary">保存分类</button>
          </form>
        </Dialog>
      )}
    </>
  );
}
