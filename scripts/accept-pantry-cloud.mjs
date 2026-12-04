import { chromium, devices, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve, extname, sep } from "node:path";
import { once } from "node:events";
import { isDeepStrictEqual } from "node:util";

process.loadEnvFile(".env.local");
process.loadEnvFile(".local/sync-test.env");
const env = process.env;
const mark = "V12验收-" + randomUUID().slice(0, 8);
const initialFood = mark + "-鸡蛋",
  food = mark + "-鲜蛋",
  recipe = mark + "-煎蛋";
const servers = [],
  sessions = [],
  changeBuild = new Map();
const sha = (value) => createHash("sha256").update(value).digest("hex");
let phase = "初始化",
  browser,
  a,
  mobileAccount,
  b,
  original,
  originalB,
  owner,
  foodId,
  recipeId;
const photoPaths = new Set();
function check(value, message) {
  if (!value) throw Error(message);
}
function step(label) {
  phase = label;
  console.log(label);
}

async function staticApp(dir) {
  let root = resolve(dir);
  await readFile(resolve(root, "index.html"));
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(
        new URL(req.url, "http://localhost").pathname,
      );
      const file = resolve(root, "." + (path === "/" ? "/index.html" : path));
      if (!file.startsWith(root + sep)) throw Error();
      const body = await readFile(file);
      const mime = {
        ".js": "application/javascript",
        ".css": "text/css",
        ".html": "text/html",
        ".webp": "image/webp",
        ".png": "image/png",
        ".webmanifest": "application/manifest+json",
      };
      res
        .writeHead(200, {
          "cache-control": "no-store",
          "content-type": mime[extname(file)] || "application/octet-stream",
        })
        .end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  servers.push(server);
  const origin = "http://127.0.0.1:" + server.address().port;
  changeBuild.set(origin, (dir) => {
    root = resolve(dir);
  });
  return origin;
}
async function client(tag) {
  const api = createClient(
    env.VITE_SUPABASE_URL,
    env.VITE_SUPABASE_PUBLISHABLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  let login;
  for (let attempt = 0; attempt < 20; attempt++) {
    login = await api.auth.signInWithPassword({
      email: env["TEST_EMAIL_" + tag],
      password: env["TEST_PASSWORD_" + tag],
    });
    if (login.error?.status !== 429) break;
    if (attempt === 0) console.log("认证服务返回 429，按分钟等待重试");
    await new Promise((done) => setTimeout(done, 60000));
  }
  check(
    !login.error && login.data.user,
    "普通账号登录失败 HTTP " +
      login.error?.status +
      " " +
      (login.error?.code ?? ""),
  );
  sessions.push(api);
  return api;
}
async function remote(api) {
  const { data, error } = await api
    .from("menu_state")
    .select("body,owner,revision,tombstones")
    .maybeSingle();
  check(!error, "读取普通账号失败");
  return data;
}
async function makePage(origin, mobile = false, authenticated = true) {
  const ctx = await browser.newContext({
    ...(mobile ? devices["Pixel 7"] : {}),
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    serviceWorkers: "block",
    baseURL: origin,
  });
  if (authenticated) {
    const { data } = await (mobile ? mobileAccount : a).auth.getSession();
    check(data.session, "缺少测试会话");
    await ctx.addInitScript(
      ({ origin, session }) => {
        if (
          location.origin === origin &&
          !sessionStorage.getItem("test-session-opened")
        ) {
          localStorage.setItem("weekly-menu-auth-v11", JSON.stringify(session));
          sessionStorage.setItem("test-session-opened", "1");
        }
      },
      { origin, session: data.session },
    );
  }
  const p = await ctx.newPage();
  p.setDefaultTimeout(15000);
  p.on("dialog", (d) => d.accept());
  await p.goto("/#/settings");
  if (authenticated) {
    await button(p, "立即同步").waitFor();
    await sync(p);
  }
  return p;
}
const button = (p, name) => p.getByRole("button", { name, exact: true });
const link = (p, name) => p.getByRole("link", { name, exact: true }).click();
const dialog = (p) => p.getByRole("dialog").last();
const card = (p, name) =>
  p
    .locator(".recipe-open")
    .filter({ has: p.getByRole("heading", { name, exact: true }) });
async function sync(p) {
  await link(p, "系统设置");
  const badge = p.locator(".sync-badge");
  for (let attempt = 0; attempt < 12; attempt++) {
    await button(p, "立即同步").click();
    const state = await p.evaluate(
      (owner) =>
        new Promise((resolve, reject) => {
          const req = indexedDB.open("weekly-menu-cloud-" + owner);
          req.onerror = () => reject(Error("读取本机账号修订失败"));
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction("sync");
            const store = tx.objectStore("sync");
            const base = store.get("base"),
              queue = store.get("pending");
            tx.oncomplete = () => {
              db.close();
              resolve({
                revision: base.result?.version,
                pending: Boolean(queue.result),
              });
            };
          };
        }),
      owner,
    );
    const server = await remote(a);
    if (!state.pending && state.revision === server.revision) {
      await expect(badge).toContainText("已同步", { timeout: 30000 });
      return;
    }
    await new Promise((done) => setTimeout(done, 1000));
  }
  throw Error(
    "同步未完成：" +
      (await badge.textContent()) +
      "；" +
      (await badge.getAttribute("title")),
  );
}
async function stock(p, name, n) {
  await link(p, "食材库");
  await expect(card(p, name)).toContainText(n + " 个");
}
async function consume(p, n) {
  await card(p, food).click();
  await button(dialog(p), "手动消耗").click();
  await dialog(p).getByLabel("本次数量").fill(String(n));
  await button(dialog(p), "确认手动消耗").click();
  await button(dialog(p), "关闭").click();
}
async function backup(p) {
  await link(p, "系统设置");
  const next = p.waitForEvent("download");
  await button(p, "导出全部数据").click();
  return readFile(await (await next).path());
}
async function photo(api, ref) {
  const result = await api.storage.from("menu-photos").download(ref.path);
  check(
    !result.error &&
      result.data &&
      result.data.size === ref.size &&
      sha(Buffer.from(await result.data.arrayBuffer())) === ref.hash,
    "照片内容或长度不一致",
  );
}
function compareOld(before, after) {
  if (!before) return;
  for (const [table, rows] of Object.entries(before.body)) {
    const map = new Map(after.body[table].map((r) => [r.id, r]));
    for (const row of rows)
      check(
        isDeepStrictEqual(row, map.get(row.id)),
        "原有业务行内容变化：" + table,
      );
  }
}
async function cleanup() {
  const row = await remote(a);
  if (!row || row.owner !== owner) return;
  const foods =
    row.body.foods?.filter((r) => [initialFood, food].includes(r.name)) ?? [];
  const recipes = row.body.recipes.filter(
    (r) => r.name === recipe || r.name === mark + "-旧版",
  );
  const foodIds = new Set(foods.map((r) => r.id)),
    recipeIds = new Set(recipes.map((r) => r.id));
  for (const r of [...foods, ...recipes])
    if (r.image) photoPaths.add(r.image.path);
  if (foods.length || recipes.length) {
    const next = { ...row.body };
    for (const t of [
      "foods",
      "recipes",
      "batches",
      "moves",
      "links",
      "cookingRecords",
    ]) {
      if (next[t])
        next[t] = next[t].filter(
          (r) =>
            !foodIds.has(r.id) &&
            !recipeIds.has(r.id) &&
            !foodIds.has(r.foodId) &&
            !recipeIds.has(r.recipeId),
        );
    }
    next.mealPlans = next.mealPlans.filter(
      (p) =>
        !p.items.length || !p.items.every((i) => recipeIds.has(i.recipeId)),
    );
    compareOld(original, { body: next });
    const result = await a.rpc("menu_commit_v12", {
      expected: row.revision,
      request_id: randomUUID(),
      snapshot: next,
    });
    check(!result.error, "验收数据定向清理失败");
  }
  for (const path of photoPaths) {
    check(path.startsWith(owner + "/"), "清理路径无效");
    const store = a.storage.from("menu-photos");
    const cut = path.lastIndexOf("/");
    let cleared = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      const contents = await store.list(path.slice(0, cut), {
        search: path.slice(cut + 1),
      });
      if (
        !contents.error &&
        !contents.data.some((f) => f.name === path.slice(cut + 1))
      ) {
        cleared = true;
        break;
      }
      if (attempt < 3 && !contents.error) await store.remove([path]);
    }
    check(cleared, "验收图片清理尚未确认");
  }
}
try {
  check(
    env.TEST_EMAIL_A &&
      env.TEST_EMAIL_B &&
      env.TEST_EMAIL_A !== env.TEST_EMAIL_B,
    "需要两个专用账号",
  );
  const current = await staticApp("dist"),
    legacy = await staticApp(".local/v12-compat-client/dist");
  a = await client("A");
  mobileAccount = await client("A");
  b = await client("B");
  original = await remote(a);
  originalB = await remote(b);
  owner = original?.owner;
  check(owner, "主测试账号缺少既有快照");
  const refs = original.body.recipes.filter((r) => r.image).map((r) => r.image);
  for (const ref of refs) await photo(a, ref);
  browser = await chromium.launch({ channel: "chrome" });
  step("V1.1 旧客户端登录和既有照片");
  const old = await makePage(legacy);
  await link(old, "菜谱库");
  for (const r of original.body.recipes.filter((r) => r.image && !r.deleted)) {
    await expect
      .poll(() =>
        card(old, r.name)
          .first()
          .locator("img")
          .evaluate((img) => img.naturalWidth),
      )
      .toBeGreaterThan(0);
  }
  step("双端新增食材、照片和到期日");
  const pc = await makePage(current),
    mobile = await makePage(current, true);
  await link(pc, "食材库");
  await button(pc, "新增食材").first().click();
  await dialog(pc).getByLabel("食材名称").fill(initialFood);
  await dialog(pc).getByLabel("默认单位", { exact: true }).fill("个");
  await dialog(pc).getByLabel("初始库存").fill("8");
  await dialog(pc).getByLabel("参考储存天数").fill("2");
  await dialog(pc)
    .getByLabel("食材照片")
    .setInputFiles("public/images/kitchen.webp");
  await button(dialog(pc), "保存食材").click();
  await expect(pc.getByRole("dialog")).toHaveCount(0);
  await sync(pc);
  await sync(mobile);
  await stock(mobile, initialFood, 8);
  await expect(card(mobile, initialFood)).toContainText("即将到期");
  await expect
    .poll(() =>
      card(mobile, initialFood)
        .locator("img")
        .evaluate((i) => i.naturalWidth),
    )
    .toBeGreaterThan(0);
  let row = await remote(a);
  const item = row.body.foods.find((r) => r.name === initialFood);
  foodId = item.id;
  photoPaths.add(item.image.path);
  await photo(a, item.image);
  const batch = row.body.batches.find((r) => r.foodId === foodId);
  await expect(card(mobile, initialFood)).toContainText(batch.expires);
  step("从手机编辑并回传电脑");
  await card(mobile, initialFood).click();
  await button(dialog(mobile), "编辑").click();
  await dialog(mobile).getByLabel("食材名称").fill(food);
  await button(dialog(mobile), "保存食材").click();
  await expect(dialog(mobile)).toHaveAttribute("aria-label", food);
  await button(dialog(mobile), "关闭").click();
  await sync(mobile);
  await sync(pc);
  await stock(pc, food, 8);
  await stock(mobile, food, 8);
  step("双端从同一库存离线扣减，验证三个独立流水和重试");
  await Promise.all([
    mobile.context().setOffline(true),
    pc.context().setOffline(true),
  ]);
  await Promise.all([consume(mobile, 2), consume(pc, 3)]);
  await stock(mobile, food, 6);
  await stock(pc, food, 5);
  await pc.context().setOffline(false);
  await sync(pc);
  await mobile.context().setOffline(false);
  await sync(mobile);
  await sync(pc);
  await stock(mobile, food, 3);
  await stock(pc, food, 3);
  row = await remote(a);
  check(
    isDeepStrictEqual(
      row.body.moves
        .filter((r) => r.batchId === batch.id)
        .map((r) => r.delta)
        .sort((x, y) => x - y),
      [-3, -2, 8],
    ),
    "并发流水错误",
  );
  await sync(pc);
  await sync(mobile);
  check((await remote(a)).revision === row.revision, "重复同步产生写入");
  step("旧客户端可读，真实旧版提交被版本保护拒绝");
  await sync(old);
  // V1.1 can briefly display a previous success while the asynchronous pull starts.
  await expect
    .poll(
      () =>
        old.evaluate(
          (owner) =>
            new Promise((resolve) => {
              const request = indexedDB.open("weekly-menu-cloud-" + owner);
              request.onsuccess = () => {
                const db = request.result,
                  base = db.transaction("sync").objectStore("sync").get("base");
                base.onsuccess = () => {
                  db.close();
                  resolve(base.result?.version);
                };
              };
            }),
          owner,
        ),
      { timeout: 45000 },
    )
    .toBe(row.revision);
  const legacyResponses = [];
  old.on("response", (r) => {
    if (
      new URL(r.url()).pathname.endsWith("/rpc/menu_commit") &&
      r.request().method() === "POST"
    )
      legacyResponses.push(r);
  });
  await button(old, "新建菜谱").first().click();
  await dialog(old)
    .getByLabel("菜品名称")
    .fill(mark + "-旧版");
  await button(dialog(old), "保存菜谱").click();
  await expect(old.getByRole("dialog")).toHaveCount(0);
  await link(old, "系统设置");
  await button(old, "立即同步").click();
  await expect(old.locator(".sync-badge")).toContainText("同步失败", {
    timeout: 60000,
  });
  check(
    legacyResponses.length > 0,
    "旧版未发起写入；界面原因：" +
      (await old.locator(".sync-badge").getAttribute("title")),
  );
  const rejected = legacyResponses.at(-1);
  check(
    !rejected.ok() && (await rejected.text()).includes("V1.2 client required"),
    "旧版请求未因版本保护被拒绝",
  );
  await expect(old.locator(".sync-badge")).toContainText("同步失败");
  check(isDeepStrictEqual(row, await remote(a)), "旧版请求改变了云端快照");
  step("同一浏览器原地升级，核对登录态、无待办缓存与旧版待提交菜谱");
  const cleanOld = await makePage(legacy);
  changeBuild.get(legacy)("dist");
  await cleanOld.reload();
  await sync(cleanOld);
  await stock(cleanOld, food, 3);
  check((await remote(a)).revision === row.revision, "只读升级写入云端");
  await old.reload();
  await sync(old);
  await stock(old, food, 3);
  await link(old, "菜谱库");
  await expect(card(old, mark + "-旧版")).toBeVisible();
  const upgraded = await remote(a);
  check(
    upgraded.body.recipes.some((r) => r.name === mark + "-旧版") &&
      isDeepStrictEqual(upgraded.body.moves, row.body.moves),
    "原地升级丢失待提交菜谱或现有流水",
  );
  await old.context().close();
  await cleanOld.context().close();
  await sync(pc);
  await sync(mobile);
  step("账号隔离，另一普通账号读取本人测试对象的结果");
  const denied = await b.from("menu_state").select("owner").eq("owner", owner);
  check(!denied.error && !denied.data.length, "账号数据隔离失败");
  for (const path of [item.image.path, refs[0]?.path].filter(Boolean)) {
    const res = await b.storage.from("menu-photos").download(path);
    check(res.error && !res.data, "账号照片隔离失败");
  }
  step("新增菜谱大图压缩、关联库存和制作扣减");
  const source = await pc.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 2400;
    c.height = 1600;
    const ctx = c.getContext("2d");
    let seed = 93;
    for (let y = 0; y < c.height; y += 8)
      for (let x = 0; x < c.width; x += 8) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        ctx.fillStyle = "#" + (seed >>> 8).toString(16).padStart(6, "0");
        ctx.fillRect(x, y, 8, 8);
      }
    return c.toDataURL("image/png").split(",")[1];
  });
  await button(pc, "新建菜谱").first().click();
  await dialog(pc).getByLabel("菜品名称").fill(recipe);
  await dialog(pc)
    .getByLabel("食材及用量")
    .fill(food + "｜1 个");
  await dialog(pc)
    .getByLabel("选择照片")
    .setInputFiles({
      name: "验收.png",
      mimeType: "image/png",
      buffer: Buffer.from(source, "base64"),
    });
  await button(dialog(pc), "保存菜谱").click();
  await expect(pc.getByRole("dialog")).toHaveCount(0);
  await link(pc, "菜谱库");
  await card(pc, recipe).click();
  await button(dialog(pc), "关联库存食材").click();
  await dialog(pc).getByLabel("原食材文本").selectOption("0");
  await dialog(pc).locator('select[name="food"]').selectOption(foodId);
  await dialog(pc).getByLabel("所需数量").fill("1");
  await button(dialog(pc), "保存关联").click();
  await expect(dialog(pc)).toContainText("食材充足");
  const planDate = Array.from(
    { length: 28 },
    (_, i) => "2030-06-" + String(i + 1).padStart(2, "0"),
  ).find((d) => !original.body.mealPlans.some((p) => p.date === d));
  check(planDate, "未找到空闲测试日期");
  await dialog(pc).getByLabel("计划日期").fill(planDate);
  await button(dialog(pc), "添加至计划").click();
  await expect(pc.getByText("已添加至计划", { exact: true })).toBeVisible();
  await button(dialog(pc), "记录制作一次").click();
  await button(dialog(pc), "记录制作并扣减食材").click();
  await expect(dialog(pc)).toContainText("累计制作 1 次");
  await button(dialog(pc), "关闭").click();
  await sync(pc);
  await sync(mobile);
  await stock(mobile, food, 2);
  row = await remote(a);
  const dish = row.body.recipes.find((r) => r.name === recipe);
  recipeId = dish.id;
  photoPaths.add(dish.image.path);
  const record = row.body.cookingRecords.find((r) => r.recipeId === recipeId);
  check(
    row.body.mealPlans.some(
      (p) =>
        p.date === planDate && p.items.some((i) => i.recipeId === recipeId),
    ),
    "计划未同步",
  );
  check(
    record &&
      row.body.moves.some(
        (r) =>
          r.cookingId === record.id && r.batchId === batch.id && r.delta === -1,
      ),
    "制作记录与库存不匹配",
  );
  check(
    dish.image.width <= 1200 &&
      dish.image.height <= 1200 &&
      dish.image.size <= 307200 &&
      dish.image.size < Buffer.byteLength(source, "base64"),
    "图片压缩结果无效",
  );
  await photo(a, dish.image);
  console.log(
    "压缩：PNG 2400×1600",
    Buffer.byteLength(source, "base64"),
    "→",
    dish.image.type,
    dish.image.width,
    dish.image.height,
    dish.image.size,
  );
  step("含照片的全量 JSON 导出及独立访客空间恢复");
  const file = await backup(mobile),
    exported = JSON.parse(file);
  check(
    exported.formatVersion === 2 && exported.databaseVersion === 4,
    "备份版本错误",
  );
  const guest = await makePage(current, false, false);
  await guest.getByLabel("恢复模式").selectOption("replace");
  await guest.getByLabel("导入备份").setInputFiles({
    name: "验收.json",
    mimeType: "application/json",
    buffer: file,
  });
  await expect(
    guest.getByText("备份已完整恢复", { exact: true }),
  ).toBeVisible();
  await guest.reload();
  await stock(guest, food, 2);
  const restored = JSON.parse(await backup(guest));
  check(
    isDeepStrictEqual(exported.data, restored.data),
    "重导出的数据或照片发生变化",
  );
  step("跨端撤销制作、食材软删除及原批次流水保留");
  await link(mobile, "制作记录与统计");
  await button(mobile, "删除记录" + recipe).click();
  await sync(mobile);
  await sync(pc);
  await stock(pc, food, 3);
  step("超量并发被阻止，保留本地修改，撤销后重新合并");
  await stock(mobile, food, 3);
  await Promise.all([
    pc.context().setOffline(true),
    mobile.context().setOffline(true),
  ]);
  await Promise.all([consume(pc, 2), consume(mobile, 2)]);
  await pc.context().setOffline(false);
  await sync(pc);
  const winning = await remote(a);
  await mobile.context().setOffline(false);
  await expect(mobile.locator(".sync-badge")).toContainText("同步失败", {
    timeout: 40000,
  });
  check(
    (await mobile.locator(".sync-badge").getAttribute("title")).includes(
      "库存不足",
    ),
    "未出现明确的超量冲突提示",
  );
  check(isDeepStrictEqual(winning, await remote(a)), "超量冲突改变了云端快照");
  await card(mobile, food).click();
  const latest = dialog(mobile)
    .locator(".list-line")
    .filter({ hasText: "手动消耗" })
    .first();
  await button(latest, "撤销").click();
  await button(dialog(mobile), "关闭").click();
  await sync(mobile);
  await sync(pc);
  await stock(mobile, food, 1);
  await stock(pc, food, 1);
  step("食材软删除同步与原批次保留");
  await card(pc, food).click();
  await button(dialog(pc), "删除食材").click();
  await expect(card(pc, food)).toHaveCount(0);
  await sync(pc);
  await sync(mobile);
  await link(mobile, "食材库");
  await expect(card(mobile, food)).toHaveCount(0);
  row = await remote(a);
  check(
    row.body.foods.find((r) => r.id === foodId)?.deleted &&
      row.body.moves
        .filter((r) => r.batchId === batch.id)
        .reduce((n, r) => n + r.delta, 0) === 1 &&
      !row.body.cookingRecords.some((r) => r.id === record.id),
    "软删除或撤销不一致",
  );
  compareOld(original, row);
  check(isDeepStrictEqual(originalB, await remote(b)), "账号 B 快照发生变化");
} catch (error) {
  process.exitCode = 1;
  const note = String(error.message)
    .split("\n")
    .filter((v) => !v.includes("@") && !v.includes("password"))
    .slice(0, 7)
    .join(" ");
  console.error("未通过：", phase, note);
} finally {
  if (browser) await browser.close();
  try {
    if (a && original) {
      await cleanup();
      const final = await remote(a);
      compareOld(original, final);
      for (const r of original.body.recipes)
        if (r.image) await photo(a, r.image);
      for (const [table, list] of Object.entries(final.body))
        check(
          list.length === (original.body[table]?.length ?? 0),
          "定向清理后集合数量不一致：" + table,
        );
      check(isDeepStrictEqual(originalB, await remote(b)), "账号 B 状态变化");
      console.log(
        "清理及原有行与照片复核通过，测试账号最终修订",
        final.revision,
      );
    }
  } catch (error) {
    process.exitCode = 1;
    console.error("复核失败", error.message);
  }
  for (const api of sessions) await api.auth.signOut({ scope: "local" });
  for (const server of servers) server.close();
}
