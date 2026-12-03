import { test, expect } from "@playwright/test";
test("大图、EXIF 方向、小图复用、失败保护和离线刷新", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "新建菜谱" }).first().click();
  const input = page.getByLabel("选择照片");
  // Generate private-data-free fixtures in the browser, then dispatch a real file selection.
  async function choose(format: string, w: number, h: number, rotate = false) {
    return input.evaluate(
      async (el, args) => {
        const canvas = document.createElement("canvas");
        canvas.width = args.w;
        canvas.height = args.h;
        const ctx = canvas.getContext("2d")!,
          pixels = ctx.createImageData(args.w, args.h);
        let seed = 17;
        for (let i = 0; i < pixels.data.length; i += 4) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          pixels.data[i] = seed >>> 24;
          pixels.data[i + 1] = seed >>> 16;
          pixels.data[i + 2] = seed >>> 8;
          pixels.data[i + 3] = 255;
        }
        ctx.putImageData(pixels, 0, 0);
        const encoded = await new Promise<Blob>((res) =>
          canvas.toBlob((b) => res(b!), args.format, 0.98),
        );
        let blob = encoded;
        if (args.rotate) {
          const exif = new Uint8Array([
            255, 225, 0, 34, 69, 120, 105, 102, 0, 0, 73, 73, 42, 0, 8, 0, 0, 0,
            1, 0, 18, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0,
          ]);
          blob = new Blob([encoded.slice(0, 2), exif, encoded.slice(2)], {
            type: args.format,
          });
        }
        const transfer = new DataTransfer();
        transfer.items.add(new File([blob], "test", { type: args.format }));
        (el as HTMLInputElement).files = transfer.files;
        el.dispatchEvent(new Event("change", { bubbles: true }));
        return {
          size: blob.size,
          bytes: Array.from(
            new Uint8Array(await (wSmall() ? blob : new Blob()).arrayBuffer()),
          ),
        };
        function wSmall() {
          return args.w < 100;
        }
      },
      { format, w, h, rotate },
    );
  }
  const jpeg = await choose("image/jpeg", 3200, 2400, true);
  expect(jpeg.size).toBeGreaterThan(5e6);
  const preview = page.locator(".cover-edit img");
  await expect
    .poll(() => preview.evaluate((i: HTMLImageElement) => i.naturalHeight))
    .toBeGreaterThan(0);
  expect(
    await preview.evaluate(async (i: HTMLImageElement) => ({
      portrait: i.naturalHeight > i.naturalWidth && i.naturalHeight <= 1200,
      size: (await (await fetch(i.src)).blob()).size,
    })),
  ).toEqual({ portrait: true, size: expect.any(Number) });
  expect(
    await preview.evaluate(
      async (i: HTMLImageElement) => (await (await fetch(i.src)).blob()).size,
    ),
  ).toBeLessThanOrEqual(300 * 1024);
  await choose("image/png", 2200, 1450);
  await expect
    .poll(() =>
      preview.evaluate(
        (i: HTMLImageElement) =>
          i.naturalWidth > i.naturalHeight && i.naturalWidth <= 1200,
      ),
    )
    .toBe(true);
  expect(
    await preview.evaluate(
      async (i: HTMLImageElement) => (await (await fetch(i.src)).blob()).type,
    ),
  ).toBe("image/webp");
  const small = await choose("image/webp", 64, 42);
  await expect
    .poll(() => preview.evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBe(64);
  const bytes = () =>
    preview.evaluate(async (i: HTMLImageElement) =>
      Array.from(new Uint8Array(await (await fetch(i.src)).arrayBuffer())),
    );
  const smallOutput = await bytes();
  // Canvas may insert an ICC profile. Compare the compressed VP8 bitstream,
  // which must survive optional metadata stripping byte-for-byte.
  function pixels(values: number[]) {
    const buffer = Buffer.from(values);
    for (let i = 12; i + 8 <= buffer.length;) {
      const n = buffer.readUInt32LE(i + 4);
      if (["VP8 ", "VP8L"].includes(buffer.toString("ascii", i, i + 4)))
        return buffer.subarray(i + 8, i + 8 + n);
      i += 8 + n + (n % 2);
    }
    throw Error("缺少 WebP 像素块");
  }
  expect(pixels(smallOutput).equals(pixels(small.bytes))).toBe(true);
  await input.setInputFiles({
    name: "wrong.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("invalid"),
  });
  await expect(page.getByText("压缩失败，原照片已保留")).toBeVisible();
  expect(await bytes()).toEqual(smallOutput);
  await page.getByLabel("菜品名称").fill("离线照片");
  await page.getByRole("button", { name: "保存菜谱" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("link", { name: "菜谱库" }).click();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator(".recipe-open")).toContainText("离线照片");
  await expect
    .poll(() =>
      page
        .locator(".recipe-open img")
        .evaluate((i: HTMLImageElement) => i.naturalWidth),
    )
    .toBe(64);
});

test("历史备份照片可批量优化，旧版备份保持可用", async ({ page }) => {
  const { readFile } = await import("node:fs/promises"),
    cover = await readFile("public/images/kitchen.webp"),
    id = crypto.randomUUID(),
    time = new Date().toISOString();
  const recipe = {
    id,
    name: "旧封面",
    photo: "data:image/webp;base64," + cover.toString("base64"),
    category: "其他",
    meals: [],
    ingredients: [],
    seasonings: [],
    steps: [],
    minutes: 5,
    difficulty: "简单",
    notes: "",
    favorite: false,
    created: time,
    updated: time,
    deleted: false,
  };
  const backup = {
    app: "weekly-menu",
    databaseVersion: 2,
    exportedAt: time,
    data: {
      recipes: [recipe],
      mealPlans: [],
      cookingRecords: [],
      categories: [{ id: crypto.randomUUID(), name: "其他" }],
      settings: [],
    },
  };
  page.on("dialog", (d) => d.accept());
  await page.goto("/#/settings");
  await page.getByLabel("导入备份").setInputFiles({
    name: "test.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(
    page.getByText("1 道菜谱 · 0 个餐次 · 0 条制作记录"),
  ).toBeVisible();
  await page.getByRole("button", { name: "扫描历史图片" }).click();
  await expect(page.getByText(/可优化 1 张/)).toBeVisible();
  await page.getByRole("button", { name: "批量优化" }).click();
  await expect(page.getByText("已完成 · 处理 1 张，失败 0 张")).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出全部数据" }).click();
  const file = JSON.parse(
    await readFile((await (await download).path())!, "utf8"),
  );
  expect(file.data.recipes[0].photo.length).toBeLessThan(recipe.photo.length);
});
