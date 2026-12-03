import "fake-indexeddb/auto";
import { it, expect, vi } from "vitest";
import { db, selectAccount } from "../../src/db";
import { uid, now } from "../../src/types";
const backend = vi.hoisted(() => ({ row: null as any, fail: false }));
vi.mock("../../src/cloud/client", () => ({
  account: { id: "test" },
  cloud: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: backend.row, error: null }),
        }),
      }),
    }),
    rpc: async (_name: string, args: any) => {
      if (backend.fail) return { error: "offline" };
      if (args.expected !== (backend.row?.revision ?? 0))
        return { error: "conflict" };
      backend.row = {
        body: args.snapshot,
        operation: args.request_id,
        revision: args.expected + 1,
        updated_at: new Date().toISOString(),
      };
      return { data: backend.row.revision };
    },
  },
}));
import { sync, conflict } from "../../src/cloud/sync";
it("持久队列、断网重试、两台设备恢复、并发冲突与事务回滚", async () => {
  vi.stubGlobal("navigator", { onLine: true });
  selectAccount("test-device-a");
  await db.open();
  expect(await db.sync.get("pending")).toBeUndefined();
  const name = db.name,
    recipeId = uid();
  await db.recipes.add({
    id: recipeId,
    name: "试做",
    category: "其他",
    meals: [],
    ingredients: [],
    seasonings: [],
    steps: [],
    minutes: 1,
    difficulty: "简单",
    notes: "",
    favorite: false,
    created: now(),
    updated: now(),
    deleted: false,
  });
  const token = (await db.sync.get("pending"))?.token;
  expect(token).toBeTruthy();
  db.close();
  await db.open();
  expect((await db.sync.get("pending"))?.token).toBe(token);
  backend.fail = true;
  await expect(sync()).rejects.toThrow();
  expect(await db.recipes.count()).toBe(1);
  backend.fail = false;
  await sync();
  expect(await db.sync.get("pending")).toBeUndefined();
  await sync();
  expect(backend.row.revision).toBe(1);
  selectAccount("test-device-b");
  await sync();
  expect((await db.recipes.get(recipeId))?.name).toBe("试做");
  await db.recipes.update(recipeId, { name: "平板版" });
  await sync();
  selectAccount(name.replace("weekly-menu-cloud-", ""));
  await db.recipes.update(recipeId, { name: "离线版" });
  await expect(sync()).rejects.toThrow();
  expect(conflict).toBe(true);
  expect((await db.recipes.get(recipeId))?.name).toBe("离线版");
  await sync(true);
  expect((await db.recipes.get(recipeId))?.name).toBe("平板版");
  expect(await db.sync.get("pending")).toBeUndefined();
  await expect(
    db.transaction("rw", db.recipes, async () => {
      await db.recipes.delete(recipeId);
      throw Error("取消");
    }),
  ).rejects.toThrow();
  expect(await db.sync.get("pending")).toBeUndefined();
  expect(await db.recipes.count()).toBe(1);
  await db.delete();
  vi.unstubAllGlobals();
});
