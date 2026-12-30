import assert from "node:assert/strict";
import { test } from "node:test";
import { inBrowser, useBrowserSession } from "./browser_harness.ts";
import { resource, configureReservation } from "./reservationPage.ts";
import { comparisons } from "./designComparisons.ts";
useBrowserSession();
// 構成比較を登録した新しい自由設計画面にも同じ検査を適用する。
const paths = new Set([
  "challenges/private-database/",
  "challenges/world-boss/design/",
  ...comparisons.map((c) => c.path),
]);
for (const path of paths) {
  test(path + " の要件・構成図・実行欄はPCでは横に、スマートフォンでは縦に並ぶ", async () => {
    await inBrowser("layout-" + path.replaceAll("/", "-"), async ({ page, origin }) => {
      await page.goto(origin + "/" + path + "?mode=browser");
      const grid = page.locator(".workbench-columns");
      await grid.locator(".design-area .palette .palette-item").first().waitFor({ timeout: 6000 });
      for (const selector of [
        ".topbar",
        ".design-area .canvas",
        ".design-area .reset-diagram",
        ".run-area .current-assessment",
      ])
        assert.ok(await page.locator(selector).isVisible(), selector);
      for (const width of [1280, 375]) {
        await page.setViewportSize({ width, height: 812 });
        const boxes = await Promise.all(
          [".requirement", ".design-area", ".run-area"].map(async (selector) => {
            const box = await grid.locator(":scope > " + selector).boundingBox();
            assert.ok(box);
            return box;
          }),
        );
        for (const [i, box] of boxes.entries()) {
          const prev = boxes[i - 1];
          if (prev)
            assert.ok(
              width === 375 ? prev.y + prev.height <= box.y + 1 : prev.x + prev.width <= box.x + 1,
              JSON.stringify(boxes),
            );
          assert.ok(box.x >= 0 && box.x + box.width <= width + 1);
        }
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      }
    });
  });
}
test("予約販売のパレット配置・接続・Esc・移動・削除", async () => {
  await inBrowser("reservation-canvas", async ({ page, origin }) => {
    await page.goto(origin + "/challenges/reservation/?mode=browser");
    const canvas = page.locator(".canvas");
    await page
      .getByRole("button", { name: "Lambda（予約受付）" })
      .dragTo(canvas, { targetPosition: { x: 142, y: 236 } });
    const entry = resource(page, "entry");
    await entry.waitFor({ timeout: 4000 });
    const start = resource(page, "buyers").getByRole("button", { name: "つなぐ", exact: true });
    await start.press("Enter");
    await page.keyboard.press("Escape");
    await start.waitFor();
    await start.dragTo(entry);
    await page.locator('[data-from="buyers"]').waitFor({ timeout: 4000 });
    await resource(page, "gateway").getByRole("button", { name: "つなぐ", exact: true }).click();
    await entry.getByRole("button", { name: "ここへつなぐ" }).click();
    await page.getByRole("alert").waitFor({ timeout: 4000 });
    await page.keyboard.press("Escape");
    const handle = entry.locator(".node-handle");
    const old = await entry.boundingBox();
    await handle.dragTo(canvas, { targetPosition: { x: 300, y: 280 } });
    assert.notEqual((await entry.boundingBox())?.x, old?.x);
    await entry.getByRole("button", { name: /構成図から削除/ }).click();
    assert.equal(await page.locator(".connection-stroke").count(), 0);
    await configureReservation(page, "different");
    await resource(page, "T2")
      .getByRole("button", { name: /構成図から削除/ })
      .click();
    assert.equal(await page.locator(".connection-stroke").count(), 4);
    assert.ok(await page.getByRole("button", { name: "基本実験をまとめて試す" }).isDisabled());
  });
});

test("375pxでもキーボードで予約を接続・解除できる", async () => {
  await inBrowser("mobile-sale", async ({ page, origin }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(origin + "/challenges/reservation/?mode=browser");
    await page.getByRole("button", { name: "Lambda（予約受付）" }).press("Enter");
    await resource(page, "buyers")
      .getByRole("button", { name: "つなぐ", exact: true })
      .press("Enter");
    await resource(page, "entry").getByRole("button", { name: "ここへつなぐ" }).press("Enter");
    await page.locator("[data-from=buyers]").waitFor({ timeout: 3000 });
    await page.locator("[data-from=buyers] button").press("Enter");
    assert.equal(await page.locator(".connection-stroke").count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
  });
});
