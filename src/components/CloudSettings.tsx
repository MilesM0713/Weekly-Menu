import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { account, cloud, logout } from "../cloud/client";
import {
  subscribe,
  status,
  last,
  detail,
  sync,
  conflict,
  migrate,
  cleanup,
} from "../cloud/sync";
import { inventory, digest } from "../cloud/storage";
import { db } from "../db";
import { themeId } from "../lib/backup";
import { compress } from "../lib/image";
import { inspect, profiles, sizeText, type Quality } from "../lib/imageCodec";
import { type Common } from "./ui";
function useStatus() {
  useSyncExternalStore(subscribe, () => [status, last, detail].join("|"));
}
export function SyncBadge() {
  useStatus();
  return (
    <small role="status" className="sync-badge" title={detail || last}>
      {account ? status : "本地模式"}
      {account && last && (
        <time>
          {" "}
          ·{" "}
          {new Date(last).toLocaleTimeString("zh-CN", {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </time>
      )}
    </small>
  );
}
export function CloudSettings({ data, run }: Common) {
  useStatus();
  const [email, E] = useState(""),
    [password, P] = useState(""),
    [saved, S] = useState(false),
    [working, W] = useState(false);
  const [progress, G] = useState(""),
    [scan, A] = useState<{ ids: string[]; saving: number }>(),
    [cloudSize, B] = useState<number>(),
    [pending, U] = useState(0);
  const cancel = useRef(false),
    quality = data.settings[0]?.quality ?? "标准",
    photos = [
      ...data.recipes.map((r) => ({ ...r, key: r.id })),
      ...data.foods.map((r) => ({ ...r, key: "foods/" + r.id })),
    ].filter((r) => r.photo),
    total = photos.reduce((s, r) => s + r.photo!.size, 0);
  useEffect(() => {
    let active = true;
    if (account)
      void (async () => {
        const base = await db.sync.get("base");
        let bytes = 0;
        for (const r of photos)
          if (base?.images?.[r.key] !== (await digest(r.photo!)))
            bytes += r.photo!.size;
        if (active) U(bytes);
      })();
    return () => {
      active = false;
    };
  }, [data]);
  useEffect(
    () => () => {
      cancel.current = true;
    },
    [],
  );
  async function examine() {
    const [edge, target] = profiles[quality],
      ids: string[] = [];
    let saving = 0;
    for (const r of photos) {
      const blob = r.photo!;
      try {
        const info = await inspect(blob);
        if (
          info.clean &&
          blob.size <= target * 1024 &&
          Math.max(info.width, info.height) <= edge
        )
          continue;
      } catch {
        /* retain unreadable images for reporting */
      }
      ids.push(r.key);
      saving += Math.max(0, blob.size - target * 1024);
    }
    const result = { ids, saving };
    A(result);
    return result;
  }
  async function optimize() {
    if (
      !confirm(
        "批量压缩可能降低画质。请先导出完整备份，确认使用当前质量模式优化照片？",
      )
    )
      return;
    W(true);
    cancel.current = false;
    let count = 0,
      failed = 0;
    try {
      const { ids } = await examine();
      for (const key of ids) {
        const table = db.table(key.startsWith("foods/") ? "foods" : "recipes"),
          id = key.split("/").at(-1)!;
        if (cancel.current) break;
        const r = await table.get(id);
        if (!r?.photo) continue;
        try {
          const next = await compress(r.photo, quality);
          const bitmap = await createImageBitmap(next);
          bitmap.close();
          await db.transaction("rw", table, async () => {
            const current = await table.get(id);
            if (current?.updated === r.updated)
              await table.update(id, {
                photo: next,
                photoQuality: quality,
                updated: new Date().toISOString(),
              });
          });
        } catch {
          failed++;
        }
        G(++count + " / " + ids.length + "，失败 " + failed);
      }
      G(
        (cancel.current ? "已取消" : "已完成") +
          " · 处理 " +
          count +
          " 张，失败 " +
          failed +
          " 张",
      );
      A(undefined);
    } finally {
      W(false);
    }
  }
  return (
    <>
      <section className="panel settings">
        <h2>账号与同步</h2>
        {!cloud ? (
          <p>
            当前使用本地模式。部署者配置 Supabase 后可使用邮箱登录并跨设备同步。
          </p>
        ) : !account ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                if (
                  !confirm(
                    "首次登录前建议先导出完整备份。登录后将打开账号专属空间，访客数据保留在本机。继续登录？",
                  )
                )
                  throw Error("已取消登录");
                const { error } = await cloud!.auth.signInWithPassword({
                  email,
                  password,
                });
                if (error)
                  throw Error("登录失败，请检查邮箱、密码和邮箱验证状态");
              }, "登录成功");
            }}
          >
            <label>
              邮箱
              <input
                required
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => E(e.target.value)}
              />
            </label>
            <label>
              密码
              <input
                required
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => P(e.target.value)}
              />
            </label>
            <button>登录并同步</button>
            <button
              type="button"
              onClick={() =>
                run(async () => {
                  const { error } = await cloud!.auth.signUp({
                    email,
                    password,
                  });
                  if (error) throw Error("注册失败，请检查邮箱和密码");
                  S(true);
                }, "注册请求已提交")
              }
            >
              注册账号
            </button>
            {saved && <p>请按邮箱收到的提示完成验证。</p>}
          </form>
        ) : (
          <>
            <p>
              {account.email} · {status}
            </p>
            <p>
              最近同步：
              {last ? new Date(last).toLocaleString("zh-CN") : "尚无记录"}
            </p>
            {detail && <p role="alert">{detail}</p>}
            <div className="actions">
              <button onClick={() => run(() => sync(), "同步检查完成")}>
                立即同步
              </button>
              <button
                onClick={() => {
                  if (
                    confirm(
                      "请先备份。将本机访客数据合并到此账号，同 ID 保留账号版本；餐次或关联冲突将整批撤销。继续？",
                    )
                  )
                    void run(migrate, "迁移完成");
                }}
              >
                合并本机访客数据
              </button>
              {conflict && (
                <button
                  onClick={() => {
                    if (
                      confirm(
                        "请先导出本机备份。确定用云端版本替换本机账号空间的未同步修改？",
                      )
                    )
                      void run(() => sync(true), "云端版本已恢复");
                  }}
                >
                  恢复云端版本
                </button>
              )}
              <button
                onClick={() =>
                  run(async () => {
                    await sync();
                    if (await db.sync.get("pending"))
                      throw Error(
                        "仍有待同步修改，请联网完成同步或先备份并处理冲突",
                      );
                    await logout();
                  }, "已退出")
                }
              >
                退出并清理账号缓存
              </button>
            </div>
          </>
        )}
      </section>
      <section className="panel settings">
        <h2>图片存储空间</h2>
        <p>
          {photos.length} 张照片 · 本地 {sizeText(total)} · 平均每张{" "}
          {sizeText(total / (photos.length || 1))}
        </p>
        {account && (
          <p>
            云端文件合计：
            {cloudSize === undefined ? "尚未查询" : sizeText(cloudSize)} ·
            待同步照片估算：{sizeText(pending)}
          </p>
        )}
        <label>
          新增照片质量
          <select
            value={quality}
            disabled={working}
            onChange={(e) => {
              const value = e.target.value as Quality;
              void run(
                () =>
                  db.settings.put({
                    ...data.settings[0],
                    id: themeId,
                    value: data.settings[0]?.value ?? "跟随系统",
                    quality: value,
                  }),
                "照片质量已更新",
              );
              A(undefined);
            }}
          >
            {Object.keys(profiles).map((q) => (
              <option key={q}>{q}</option>
            ))}
          </select>
        </label>
        <div className="actions">
          <button disabled={working} onClick={() => run(examine, "扫描完成")}>
            扫描历史图片
          </button>
          <button
            disabled={working || !photos.length}
            onClick={() => run(optimize, "图片优化检查结束")}
          >
            批量优化
          </button>
          {working && (
            <button
              onClick={() => {
                cancel.current = true;
              }}
            >
              取消剩余任务
            </button>
          )}
          {account && (
            <>
              <button
                onClick={() =>
                  run(
                    async () =>
                      B((await inventory()).reduce((n, r) => n + r.size, 0)),
                    "云端用量已更新",
                  )
                }
              >
                查询云端用量
              </button>
              <button
                onClick={() => {
                  if (
                    confirm("清理超过一天且已无引用的云端图片？请先导出备份。")
                  )
                    void run(cleanup, "清理完成");
                }}
              >
                清理无效图片
              </button>
            </>
          )}
        </div>
        {scan && (
          <p>
            可优化 {scan.ids.length} 张 · 按目标大小估算可节省{" "}
            {sizeText(scan.saving)}
          </p>
        )}
        {progress && <p role="status">{progress}</p>}
      </section>
    </>
  );
}
