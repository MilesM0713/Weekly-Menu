import { account, cloud } from "./client";
import { db, MenuDB } from "../db";
import { restore, parseBackup, tables, type Rows } from "../lib/backup";
import { now, uid, type Recipe } from "../types";
import { compress } from "../lib/image";
import { upload, download, bucket, inventory, type ImageRef } from "./storage";
type Manifest = Omit<Rows, "recipes"> & {
  recipes: (Omit<Recipe, "photo"> & { image?: ImageRef })[];
};
type Remote = {
  body: Manifest;
  revision: number;
  operation: string;
  updated_at: string;
  tombstones?: Record<string, number>;
};
export let status = "本地模式",
  detail = "",
  last = "",
  conflict = false;
const listeners = new Set<() => void>();
export function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
function report(value: string, message = "") {
  status = value;
  detail = message;
  listeners.forEach((fn) => fn());
}
export async function rows(source = db): Promise<Rows> {
  return source.transaction("r", source.tables, async () => ({
    recipes: await source.recipes.toArray(),
    mealPlans: await source.mealPlans.toArray(),
    categories: await source.categories.toArray(),
    cookingRecords: await source.cookingRecords.toArray(),
    settings: await source.settings.toArray(),
  }));
}
async function remote(): Promise<Remote | null> {
  const { data, error } = await cloud!
    .from("menu_state")
    .select("body,revision,operation,updated_at,tombstones")
    .eq("owner", account!.id)
    .maybeSingle();
  if (error) throw Error("无法读取云端，请检查网络与 Supabase 配置");
  return data;
}
async function cycle(preferRemote = false) {
  if (!account) return;
  if (!navigator.onLine) {
    report("离线模式");
    return;
  }
  report("正在同步");
  const initial = await db.transaction("r", db.tables, async () => ({
    queue: await db.sync.get("pending"),
    base: await db.sync.get("base"),
    local: await rows(),
  }));
  const { queue, base, local } = initial,
    server = await remote();
  const version = server?.revision ?? 0,
    changed = version !== (base?.version ?? 0);
  conflict = !!(queue && changed && queue.token !== server?.operation);
  if (conflict && !preferRemote)
    throw Error("另一台设备已提交修改。请先导出本机备份，再从云端恢复。");
  const ack = async (v: number, when: string, body: Manifest) => {
    last = when;
    await db.sync.put({
      id: "base",
      version: v,
      last: when,
      bytes: body.recipes.reduce((n, r) => n + (r.image?.size ?? 0), 0),
      images: Object.fromEntries(
        body.recipes.filter((r) => r.image).map((r) => [r.id, r.image!.hash]),
      ),
    });
    await db.sync.delete("pending");
  };
  if (server && (changed || preferRemote)) {
    const incoming = server.body;
    parseBackup(
      JSON.stringify({
        app: "weekly-menu",
        databaseVersion: 3,
        exportedAt: now(),
        data: incoming,
      }),
    );
    const restored: Recipe[] = [];
    for (const { image, ...r } of incoming.recipes) {
      const photo = image
        ? await download(
            r.id,
            image,
            local.recipes.find((v) => v.id === r.id)?.photo,
          )
        : undefined;
      restored.push({ ...r, photo });
    }
    await db.transaction("rw", db.tables, async () => {
      if ((await db.sync.get("pending"))?.token !== queue?.token)
        throw Error("同步期间有新的本地修改，将重试");
      await restore({ ...incoming, recipes: restored });
      await ack(version, server.updated_at, incoming);
    });
    conflict = false;
  } else if (queue || !server) {
    const outgoing: Manifest = { ...local, recipes: [] };
    const optimized = new Map<string, Blob>();
    for (const { photo, ...r } of local.recipes) {
      const previous = server?.body.recipes.find((v) => v.id === r.id)?.image;
      if (photo) {
        const { blob, ref } = await upload(
          r.id,
          photo,
          r.photoQuality ?? "标准",
          previous,
        );
        outgoing.recipes.push({ ...r, image: ref });
        if (blob !== photo) optimized.set(r.id, blob);
      } else outgoing.recipes.push(r);
    }
    const { data: revision, error } = await cloud!.rpc("menu_commit", {
      expected: version,
      request_id: queue?.token ?? uid(),
      snapshot: outgoing,
    });
    if (error) throw Error("云端提交失败，本地修改仍在队列中。请重试同步。");
    await db.transaction("rw", db.tables, async () => {
      if ((await db.sync.get("pending"))?.token === queue?.token) {
        for (const [id, photo] of optimized)
          await db.recipes.update(id, { photo });
        await ack(revision, now(), outgoing);
      } else await db.sync.put({ ...base, id: "base", version: revision });
    });
    const referenced = new Set(outgoing.recipes.map((r) => r.image?.path));
    const removed = (server?.body.recipes ?? []).flatMap((r) =>
      r.image && !referenced.has(r.image.path) ? [r.image.path] : [],
    );
    if (removed.length) {
      const { error } = await bucket().remove(removed);
      if (error) throw Error("餐单已同步，旧照片清理待重试，可在设置中清理");
    }
  } else last = base?.last ?? server.updated_at;
  report((await db.sync.get("pending")) ? "存在待同步数据" : "已同步");
}
let running: Promise<void> | undefined;
export function sync(preferRemote = false) {
  if (!running) {
    const action = () => cycle(preferRemote);
    running = (
      navigator.locks
        ? navigator.locks.request("weekly-menu-sync-" + account?.id, action)
        : action()
    )
      .catch((e) => {
        report(
          navigator.onLine ? "同步失败" : "离线模式",
          e instanceof Error ? e.message : "同步失败",
        );
        throw e;
      })
      .finally(() => {
        running = undefined;
      });
  }
  return running;
}
export function start() {
  if (!account) return;
  let timer: ReturnType<typeof setTimeout>;
  const auto = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void sync().catch(() => {}), 450);
  };
  const local = () => {
    report(navigator.onLine ? "存在待同步数据" : "离线模式");
    auto();
  };
  window.addEventListener("menu-write", local);
  window.addEventListener("focus", auto);
  window.addEventListener("online", auto);
  window.addEventListener("offline", () => report("离线模式"));
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) auto();
  });
  setInterval(auto, 45000);
  auto();
}
export async function migrate() {
  await sync();
  if (status !== "已同步") throw Error("请先完成在线同步");
  const guest = new MenuDB();
  try {
    const incoming = await rows(guest);
    const cloudState = await remote();
    for (const recipe of incoming.recipes) {
      if (recipe.photo && !(await db.recipes.get(recipe.id))) {
        recipe.photo = await compress(
          recipe.photo,
          recipe.photoQuality ?? "标准",
        );
      }
    }
    await db.transaction("rw", db.tables, async () => {
      const target = await rows();
      for (const t of tables) {
        for (const item of incoming[t]) {
          if (cloudState?.tombstones?.[t + "/" + item.id]) continue;
          if (target[t].some((r) => r.id === item.id)) continue;
          if (
            t === "categories" &&
            target.categories.some(
              (c) => c.name === (item as Rows["categories"][number]).name,
            )
          )
            continue;
          await db.table(t).add(item);
        }
      }
      // Validate all merged relationships before committing the transaction.
      const merged = await rows();
      parseBackup(
        JSON.stringify({
          app: "weekly-menu",
          databaseVersion: 3,
          exportedAt: now(),
          data: {
            ...merged,
            recipes: merged.recipes.map(({ photo, ...r }) => r),
          },
        }),
      );
    });
    await sync();
  } finally {
    guest.close();
  }
}
export async function cleanup() {
  await sync();
  const server = await remote();
  if (!server) throw Error("尚未创建云端数据");
  const used = new Set(server.body.recipes.map((r) => r.image?.path));
  const stale = (await inventory()).filter(
    (r) => !used.has(r.path) && Date.parse(r.created) < Date.now() - 86400000,
  );
  for (const item of stale) {
    const { error } = await bucket().remove([item.path]);
    if (error) throw Error("清理失败，可稍后重试");
  }
  return stale.length;
}
