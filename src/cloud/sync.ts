import { account, cloud } from "./client";
import { db, MenuDB } from "../db";
import { restore, parseBackup, tables, type Rows } from "../lib/backup";
import { now, uid, type Recipe } from "../types";
import { compress } from "../lib/image";
import { upload, download, bucket, inventory, type ImageRef } from "./storage";
import { empty, type Food } from "../pantry/model";
import { readPantry } from "../pantry/ledger";
import { mergeSnapshots } from "./merge";
export type Manifest = Omit<Rows, "recipes" | "foods"> & {
  foods: (Omit<Food, "photo"> & { image?: ImageRef })[];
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
    ...(await readPantry(source)),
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
  return data ? { ...data, body: { ...empty(), ...data.body } } : null;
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
  // V1.1 could acknowledge a V1.2 revision without storing its pantry collections.
  const legacyCache = Boolean(server && base && !base.baseline && !changed);
  conflict = !!(queue && changed && queue.token !== server?.operation);
  const ack = async (v: number, body: Manifest, when: string) => {
    last = when;
    const images = [...body.recipes, ...body.foods];
    await db.sync.put({
      id: "base",
      version: v,
      baseline: body,
      last: when,
      bytes: images.reduce((n, r) => n + (r.image?.size ?? 0), 0),
      images: Object.fromEntries(
        [
          ...body.recipes.map((r) => [r.id, r.image?.hash]),
          ...body.foods.map((r) => ["foods/" + r.id, r.image?.hash]),
        ].filter((pair) => pair[1]),
      ),
    });
    await db.sync.delete("pending");
  };
  const validateManifest = (m: Manifest) =>
    parseBackup(
      JSON.stringify({
        app: "weekly-menu",
        databaseVersion: 4,
        formatVersion: 2,
        exportedAt: now(),
        data: m,
      }),
    );
  const hydrate = async (m: Manifest): Promise<Rows> => {
    validateManifest(m);
    async function list<T extends { id: string; image?: ImageRef }>(
      items: T[],
      cached: { id: string; photo?: Blob }[],
      prefix: string,
    ) {
      const output = [];
      for (const { image, ...row } of items) {
        output.push({
          ...row,
          photo: image
            ? await download(
                prefix + row.id,
                image,
                cached.find((x) => x.id === row.id)?.photo,
              )
            : undefined,
        });
      }
      return output;
    }
    return {
      ...m,
      recipes: await list(m.recipes, local.recipes, ""),
      foods: await list(m.foods, local.foods, "foods/"),
    };
  };
  if (
    server &&
    (preferRemote ||
      (legacyCache && !queue) ||
      (changed && (!queue || server.operation === queue.token)))
  ) {
    const restored = await hydrate(server.body);
    await db.transaction("rw", db.tables, async () => {
      if ((await db.sync.get("pending"))?.token !== queue?.token)
        throw Error("拉取期间发生本机修改，请重试");
      await restore(restored);
      await ack(version, server.body, server.updated_at);
    });
    conflict = false;
  } else if (queue || !server) {
    if (conflict && !base?.baseline)
      throw Error("需要先备份本地数据，然后恢复云端版本");
    async function pack<
      T extends {
        id: string;
        photo?: Blob;
        photoQuality?: Recipe["photoQuality"];
      },
    >(list: T[], previous: { id: string; image?: ImageRef }[], prefix: string) {
      const output = [];
      for (const { photo, ...row } of list) {
        const ref = photo
          ? (
              await upload(
                prefix + row.id,
                photo,
                row.photoQuality ?? "标准",
                previous.find((r) => r.id === row.id)?.image,
              )
            ).ref
          : undefined;
        output.push({ ...row, image: ref });
      }
      return output;
    }
    let outgoing: Manifest = {
      ...local,
      recipes: await pack(local.recipes, server?.body.recipes ?? [], ""),
      foods: await pack(local.foods, server?.body.foods ?? [], "foods/"),
    };
    if (conflict && server && base?.baseline)
      outgoing = mergeSnapshots(base.baseline, outgoing, server.body);
    else if (legacyCache && server)
      outgoing = mergeSnapshots(
        { ...server.body, ...empty() },
        outgoing,
        server.body,
      );
    validateManifest(outgoing);
    const restored = await hydrate(outgoing);
    if ((await db.sync.get("pending"))?.token !== queue?.token)
      throw Error("本机有新的修改，将重试同步");
    const { data: revision, error } = await cloud!.rpc("menu_commit_v12", {
      expected: version,
      request_id: queue?.token ?? uid(),
      snapshot: outgoing,
    });
    if (error)
      throw Error(
        "云端提交失败。请确认 V1.2 增量 SQL 已执行，然后重试；本机修改仍然保留。",
      );
    await db.transaction("rw", db.tables, async () => {
      if ((await db.sync.get("pending"))?.token !== queue?.token) {
        // Keep the old common ancestor. Reconcile concurrent local edits against the accepted version on retry.
        return;
      }
      await restore(restored);
      await ack(revision, outgoing, now());
    });
    conflict = false;
    const paths = (m: Manifest) =>
      [...m.recipes, ...m.foods].flatMap((r) =>
        r.image ? [r.image.path] : [],
      );
    const used = new Set(paths(outgoing)),
      stale = server
        ? paths(server.body).filter((path) => !used.has(path))
        : [];
    if (stale.length) {
      const { error } = await bucket().remove(stale);
      if (error) throw Error("数据已同步，旧图片可在设置中重试清理");
    }
  } else {
    last = base?.last ?? server.updated_at;
  }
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
            foods: merged.foods.map(({ photo, ...f }) => f),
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
  const used = new Set(
    [...server.body.recipes, ...server.body.foods].map((r) => r.image?.path),
  );
  const stale = (await inventory()).filter(
    (r) => !used.has(r.path) && Date.parse(r.created) < Date.now() - 86400000,
  );
  for (const item of stale) {
    const { error } = await bucket().remove([item.path]);
    if (error) throw Error("清理失败，可稍后重试");
  }
  return stale.length;
}
