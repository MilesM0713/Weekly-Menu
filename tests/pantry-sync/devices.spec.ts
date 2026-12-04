import {
  test,
  expect,
  devices,
  type BrowserContext,
  type Page,
} from "@playwright/test";
test("隔离服务：两台设备的图片、离线出库和并发库存", async ({ browser }) => {
  const owner = crypto.randomUUID(),
    user = {
      id: owner,
      role: "authenticated",
      aud: "authenticated",
      email: "fixture@example.invalid",
      created_at: new Date().toISOString(),
      app_metadata: {},
      user_metadata: {},
    };
  const blobs = new Map<string, Buffer>();
  let row: any = null;
  async function driver(ctx: BrowserContext) {
    await ctx.route("http://127.0.0.1:43182/**", async (route) => {
      const req = route.request(),
        path = new URL(req.url()).pathname,
        method = req.method();
      const json = (value: unknown, status = 200) =>
        route.fulfill({ json: value, status });
      if (path.includes("/auth/v1/")) return json(user);
      if (path.endsWith("/menu_state")) return json(row ? [row] : []);
      if (path.endsWith("/menu_commit_v12")) {
        const args = req.postDataJSON();
        if (args.expected !== (row?.revision ?? 0))
          return json({ message: "revision conflict" }, 409);
        row = {
          owner,
          body: args.snapshot,
          revision: args.expected + 1,
          operation: args.request_id,
          updated_at: new Date().toISOString(),
        };
        return json(row.revision);
      }
      if (path.includes("/menu-photos/")) {
        const key = path.split("/menu-photos/")[1];
        if (path.includes("/info/"))
          return blobs.has(key)
            ? json({ name: key })
            : json(
                { statusCode: "404", error: "NoSuchKey", message: "Not found" },
                404,
              );
        if (method === "POST") {
          const form = await new Response(req.postDataBuffer(), {
            headers: { "content-type": req.headers()["content-type"] },
          }).formData();
          const file = [...form.values()].find(
            (x) => typeof x !== "string",
          ) as File;
          blobs.set(key, Buffer.from(await file.arrayBuffer()));
          return json({ Key: key });
        }
        if (blobs.has(key))
          return route.fulfill({
            body: blobs.get(key),
            contentType: "image/webp",
          });
      }
      return json({ message: "unknown fixture endpoint" }, 404);
    });
    await ctx.addInitScript(
      ({ user }) => {
        localStorage.setItem(
          "weekly-menu-auth-v11",
          JSON.stringify({
            access_token: "fixture-access",
            refresh_token: "fixture-refresh",
            token_type: "bearer",
            expires_at: Math.floor(Date.now() / 1000) + 7200,
            expires_in: 7200,
            user,
          }),
        );
      },
      { user },
    );
    const p = await ctx.newPage();
    await p.goto("http://127.0.0.1:43181/#/pantry");
    await expect(
      p.getByText("食材库还是空的").or(p.locator(".recipe-card")).first(),
    ).toBeVisible();
    return p;
  }
  async function sync(p: Page) {
    await p.evaluate(async () => {
      await (await import("/src/cloud/sync.ts")).sync();
    });
  }
  async function consume(p: Page, n: number) {
    await p.evaluate(async (n) => {
      const { db } = await import("/src/db/index.ts"),
        { applyMove } = await import("/src/pantry/ledger.ts"),
        b = (await db.batches.toArray())[0];
      await applyMove({
        id: crypto.randomUUID(),
        batchId: b.id,
        foodId: b.foodId,
        delta: -n,
        kind: "手动消耗",
        created: new Date().toISOString(),
        date: "2026-12-03",
        notes: "",
      });
    }, n);
  }
  const mobile = await browser.newContext({ ...devices["Pixel 7"] }),
    desktop = await browser.newContext();
  try {
    const phone = await driver(mobile);
    await sync(phone);
    await phone
      .getByRole("button", { name: "新增食材", exact: true })
      .first()
      .click();
    const form = phone.getByRole("dialog");
    await form.getByLabel("食材名称").fill("测试鸡蛋");
    await form.getByLabel("默认单位", { exact: true }).fill("个");
    await form.getByLabel("初始库存").fill("8");
    await form
      .getByLabel("食材照片")
      .setInputFiles("public/images/kitchen.webp");
    await form.getByRole("button", { name: "保存食材" }).click();
    await expect(form).toHaveCount(0);
    await sync(phone);
    expect(blobs.size).toBe(1);
    expect([...blobs.keys()][0]).toContain("/foods/");
    const pc = await driver(desktop);
    await sync(pc);
    await expect(pc.locator(".recipe-open")).toContainText("8 个");
    await expect
      .poll(() =>
        pc
          .locator(".recipe-open img")
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBeGreaterThan(0);
    await mobile.setOffline(true);
    await consume(phone, 2);
    await consume(pc, 3);
    await sync(pc);
    await mobile.setOffline(false);
    await expect(phone.locator(".recipe-open")).toContainText("3 个", {
      timeout: 15000,
    });
    await sync(pc);
    await expect(pc.locator(".recipe-open")).toContainText("3 个");
    expect(row.body.moves.length).toBe(3);
    await sync(pc);
    expect(blobs.size).toBe(1);
    // A V1.1 cache acknowledged the revision but only retained its five collections.
    for (const pending of [false, true]) {
      await pc.evaluate(async (pending) => {
        const { db } = await import("/src/db/index.ts");
        await db.transaction("rw", db.tables, async () => {
          for (const t of [
            "foods",
            "batches",
            "moves",
            "labels",
            "links",
            "shopping",
          ])
            await db.table(t).clear();
          const base = await db.sync.get("base");
          delete base.baseline;
          await db.sync.put(base);
          await db.sync.delete("pending");
          if (pending)
            await db.categories.add({
              id: crypto.randomUUID(),
              name: "旧窗口新增分类",
            });
        });
      }, pending);
      const previous = row.revision;
      await sync(pc);
      await expect(pc.locator(".recipe-open")).toContainText("3 个");
      expect(row.body.moves).toHaveLength(3);
      expect(row.revision).toBe(previous + Number(pending));
      if (pending)
        expect(
          row.body.categories.some((c) => c.name === "旧窗口新增分类"),
        ).toBe(true);
    }
  } finally {
    await mobile.close();
    await desktop.close();
  }
});
