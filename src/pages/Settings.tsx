import { useState, useEffect } from "react";
import {
  Database,
  Download,
  Upload,
  Palette,
  HardDrive,
  Trash2,
} from "lucide-react";
import {
  clearAll,
  exportData,
  parseBackup,
  restore,
  themeId,
} from "../lib/backup";
import { db } from "../db";
import { day } from "../lib/date";
import { CloudSettings } from "../components/CloudSettings";
import type { Setting } from "../types";
import type { Common } from "../components/ui";
export function Settings({ data, run }: Common) {
  const [usage, setUsage] = useState("计算中…");
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  useEffect(() => {
    navigator.storage
      ?.estimate()
      .then((v) => setUsage(((v.usage ?? 0) / 1048576).toFixed(2) + " MB"))
      .catch(() => setUsage("浏览器未提供估算"));
  }, [data]);
  return (
    <>
      <div className="section-title">
        <div>
          <h1>系统设置</h1>
          <p>管理浏览器中的菜谱数据和显示偏好。</p>
        </div>
      </div>
      <CloudSettings data={data} run={run} />
      <section className="panel settings">
        <h2>
          <HardDrive />
          本地存储
        </h2>
        <p>
          本地模式的数据仅保存在当前浏览器。清除网站数据可能丢失未备份的修改。使用同一账号登录后可同步菜谱和照片。
        </p>
        <div className="list-line">
          <span>当前站点估计占用</span>
          <strong>{usage}</strong>
        </div>
        <p>
          {data.recipes.filter((r) => !r.deleted).length} 道菜谱 ·{" "}
          {data.plans.length} 个餐次 · {data.records.length} 条制作记录
        </p>
      </section>
      <section className="panel settings">
        <h2>
          <Database />
          数据备份与恢复
        </h2>
        <p>
          JSON
          备份包含菜谱、食材及照片、饮食计划、制作记录、库存批次与流水、买菜清单和设置。
        </p>
        <label>
          恢复模式
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as typeof mode)}
          >
            <option value="merge">合并（同 ID 保留当前内容）</option>
            <option value="replace">替换全部数据</option>
          </select>
        </label>
        <div className="actions">
          <button
            onClick={() =>
              run(async () => {
                const blob = new Blob([JSON.stringify(await exportData())], {
                  type: "application/json",
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = "weekly-menu-backup-" + day() + ".json";
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 30000);
              }, "备份文件已生成")
            }
          >
            <Download />
            导出全部数据
          </button>
          <label className="btn file">
            <Upload />
            导入备份
            <input
              type="file"
              accept=".json,application/json"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                await run(async () => {
                  const text = await f.text();
                  const rows = parseBackup(text);
                  const legacy = JSON.parse(text).databaseVersion < 4;
                  for (const recipe of [...rows.recipes, ...rows.foods]) {
                    if (!recipe.photo) continue;
                    const url = URL.createObjectURL(recipe.photo);
                    try {
                      const image = new Image();
                      image.src = url;
                      await image.decode();
                    } catch {
                      throw Error("备份中存在无法读取的照片，原有数据已保留");
                    } finally {
                      URL.revokeObjectURL(url);
                    }
                  }
                  if (
                    !confirm(
                      (legacy ? "旧版备份不包含库存。" : "") +
                        (mode === "merge"
                          ? "确认合并？现有同 ID 内容保留。"
                          : "请先导出当前备份。确认替换全部菜谱、照片、库存及记录？"),
                    )
                  )
                    throw Error("已取消恢复");
                  await restore(rows, mode);
                }, "备份已完整恢复");
              }}
            />
          </label>
        </div>
      </section>
      <section className="panel settings">
        <h2>
          <Palette />
          外观设置
        </h2>
        <label>
          主题
          <select
            value={data.settings[0]?.value ?? "跟随系统"}
            onChange={(e) =>
              run(
                () =>
                  db.settings.put({
                    ...data.settings[0],
                    id: themeId,
                    value: e.target.value as Setting["value"],
                  }),
                "主题已更新",
              )
            }
          >
            {["浅色", "深色", "跟随系统"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      </section>
      <section className="panel settings">
        <h2>保质期提醒</h2>
        <label>
          提醒提前天数
          <input
            type="number"
            min="0"
            max="365"
            defaultValue={data.settings[0]?.reminderDays ?? 3}
            onBlur={(e) => {
              const n = Number(e.target.value);
              if (Number.isInteger(n) && n >= 0 && n <= 365)
                void run(
                  () =>
                    db.settings.put({
                      ...data.settings[0],
                      value: data.settings[0]?.value ?? "跟随系统",
                      id: themeId,
                      reminderDays: n,
                    }),
                  "提醒天数已保存",
                );
            }}
          />
        </label>
      </section>
      <section className="panel settings">
        <h2>数据清理</h2>
        <p>清空后只能通过已导出的备份恢复。</p>
        <button
          className="danger"
          onClick={() => {
            if (
              confirm(
                "请先导出备份。确认清空全部食材、库存、菜谱、照片、餐单和制作记录？此操作无法撤销。",
              )
            )
              void run(clearAll, "数据已清空");
          }}
        >
          <Trash2 />
          清空全部数据
        </button>
      </section>
      <p className="muted">一周菜谱 · Weekly Menu　版本 1.2.0</p>
    </>
  );
}
