import { test, expect, devices, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";

async function config(path: string) {
  const text = await readFile(path, "utf8");
  return Object.fromEntries(
    text
      .trim()
      .split(/\r?\n/)
      .map((line) => {
        const i = line.indexOf("=");
        return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
      }),
  );
}
test("真实项目：电脑、手机双向同步，离线照片、幂等和账号隔离", async ({
  browser,
  baseURL,
}) => {
  const env = await config(".env.local"),
    users = await config(".local/sync-test.env");
  if (
    !["A", "B"].every(
      (k) => users["TEST_EMAIL_" + k] && users["TEST_PASSWORD_" + k],
    ) ||
    users.TEST_EMAIL_A === users.TEST_EMAIL_B
  )
    throw Error(
      "需要两个不同的专用普通测试账号，请按 SUPABASE_SETUP.md 填写忽略文件",
    );
  const desktop = await browser.newContext({ baseURL }),
    phone = await browser.newContext({ ...devices["Pixel 7"], baseURL });
  const api = (id: "A" | "B") => {
    const client = createClient(
      env.VITE_SUPABASE_URL,
      env.VITE_SUPABASE_PUBLISHABLE_KEY,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    return client.auth
      .signInWithPassword({
        email: users["TEST_EMAIL_" + id],
        password: users["TEST_PASSWORD_" + id],
      })
      .then((result) => {
        if (result.error) throw Error("专用测试账号登录失败");
        return client;
      });
  };
  const a = await api("A"),
    b = await api("B"),
    name = "联调菜谱-" + crypto.randomUUID().slice(0, 8);
  async function login(p: Page) {
    p.on("dialog", (d) => d.accept());
    await p.goto("/#/settings");
    await p.getByLabel("邮箱", { exact: true }).fill(users.TEST_EMAIL_A);
    await p.getByLabel("密码", { exact: true }).fill(users.TEST_PASSWORD_A);
    await p.getByRole("button", { name: "登录并同步" }).click();
    await expect(p.getByRole("button", { name: "立即同步" })).toBeVisible();
    await sync(p);
  }
  async function sync(p: Page) {
    await p.getByRole("link", { name: "系统设置" }).click();
    await p.getByRole("button", { name: "立即同步" }).click();
    await expect(p.locator(".sync-badge")).toContainText("已同步", {
      timeout: 30000,
    });
  }
  async function create(p: Page, label: string) {
    await p
      .getByRole("button", { name: "新建菜谱", exact: true })
      .first()
      .click();
    await p.getByLabel("菜品名称").fill(label);
    await p.getByLabel("选择照片").setInputFiles("public/images/kitchen.webp");
    await p.getByRole("button", { name: "保存菜谱" }).click();
    await expect(p.getByRole("dialog")).toHaveCount(0);
  }
  async function view(p: Page, label: string) {
    await p.getByRole("link", { name: "菜谱库" }).click();
    const card = p.locator(".recipe-open").filter({ hasText: label });
    await expect(card).toBeVisible();
    await expect
      .poll(() =>
        card
          .locator("img")
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBeGreaterThan(0);
  }
  const tablet = await browser.newContext({
    baseURL,
    viewport: { width: 820, height: 1180 },
    hasTouch: true,
  });
  try {
    const pc = await desktop.newPage(),
      mobile = await phone.newPage();
    await login(pc);
    await create(pc, name);
    await sync(pc);
    await login(mobile);
    await view(mobile, name);
    await phone.setOffline(true);
    await create(mobile, name + "-手机");
    await phone.setOffline(false);
    await expect(mobile.locator(".sync-badge")).toContainText("已同步", {
      timeout: 45000,
    });
    await sync(pc);
    await view(pc, name + "-手机");
    const remote = async () => {
      const { data, error } = await a.from("menu_state").select().single();
      if (error) throw Error("无法读取测试账号餐单");
      return data;
    };
    const first = await remote();
    const recipe = first.body.recipes.find(
      (r: { name: string }) => r.name === name,
    );
    expect(recipe.image.size).toBeLessThanOrEqual(307200);
    await sync(pc);
    expect((await remote()).revision).toBe(first.revision);
    const files = await a.storage
      .from("menu-photos")
      .list(first.owner + "/" + recipe.id);
    expect(files.data?.length).toBe(1);
    const denied = await b
      .from("menu_state")
      .select("owner")
      .eq("owner", first.owner);
    expect(denied.error).toBeNull();
    expect(denied.data).toEqual([]);
    expect(
      (await b.storage.from("menu-photos").download(recipe.image.path)).error,
    ).toBeTruthy();
    const pad = await tablet.newPage();
    await login(pad);
    await view(pad, name + "-手机");
    await pad
      .locator(".recipe-open")
      .filter({ has: pad.getByRole("heading", { name, exact: true }) })
      .click();
    await pad.getByRole("button", { name: "编辑菜谱" }).click();
    const pattern = "**/storage/v1/object/menu-photos/**";
    await tablet.route(pattern, (route) =>
      route.request().method() === "POST" ? route.abort() : route.continue(),
    );
    await pad.getByLabel("选择照片").setInputFiles("public/icon-192.png");
    await pad.getByRole("button", { name: "保存菜谱" }).click();
    await expect(pad.locator(".sync-badge")).toContainText("同步失败", {
      timeout: 45000,
    });
    expect(
      (await a.storage.from("menu-photos").download(recipe.image.path)).error,
    ).toBeNull();
    await tablet.unroute(pattern);
    await pad.getByRole("button", { name: "关闭", exact: true }).click();
    await sync(pad);
    const after = (await remote()).body.recipes.find(
      (r: { id: string }) => r.id === recipe.id,
    );
    expect(after.image.path).not.toBe(recipe.image.path);
    await expect
      .poll(async () =>
        (
          await a.storage
            .from("menu-photos")
            .list(first.owner + "/" + recipe.id)
        ).data?.map((f) => f.name),
      )
      .toEqual([after.image.path.split("/").pop()]);
    await sync(pc);
    await pc.getByRole("link", { name: "菜谱库" }).click();
    await expect
      .poll(() =>
        pc
          .locator(".recipe-open")
          .filter({ has: pc.getByRole("heading", { name, exact: true }) })
          .locator("img")
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBe(192);
    await pad.getByRole("button", { name: "退出并清理账号缓存" }).click();
    await expect(pad.getByRole("button", { name: "登录并同步" })).toBeVisible();
    await pad.getByRole("link", { name: "菜谱库" }).click();
    await expect(pad.locator(".recipe-open")).toHaveCount(0);
  } finally {
    await Promise.all([
      desktop.close(),
      phone.close(),
      tablet.close(),
      a.auth.signOut({ scope: "local" }),
      b.auth.signOut({ scope: "local" }),
    ]);
  }
});
