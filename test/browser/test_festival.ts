import assert from "node:assert/strict";
import { test } from "node:test";
import { useBrowserSession, inBrowser, openInBrowserMode } from "./browser_harness.ts";
import {
  openFestival,
  configureFestival,
  place,
  wire,
  runFestival,
  setting,
} from "./festivalPage.ts";
useBrowserSession();
for (const width of [1280, 375])
  test("会場マップ " + width, () =>
    inBrowser("festival-" + width, async (scene) => {
      const { page } = scene;
      await page.setViewportSize({ width, height: 850 });
      await openInBrowserMode(scene);
      page.setDefaultTimeout(15000);
      await openFestival(page);
      const checkInitial = async () => {
        assert.deepEqual(
          await page
            .locator(".design-area [data-node-id]")
            .evaluateAll((cards) => cards.map((card) => card.getAttribute("data-node-id"))),
          ["map", "api"],
        );
        assert.equal(await page.locator(".palette-item:enabled").count(), 6);
      };
      await checkInitial();
      await page.screenshot({ path: ".verify-evidence/initial-" + width + ".png" });
      await place(page, "s3");
      await place(page, "dynamoDbTable");
      await page.getByRole("button", { name: "構成図をリセット" }).click();
      await page.getByRole("button", { name: "リセットする" }).click();
      await checkInitial();
      await place(page, "cf");
      await wire(page, "map", "cf");
      await page.locator("[data-from=map] button").click();
      await page.locator("[data-node-id=cf] .remove-node").click();
      await configureFestival(page, width === 1280 ? "A" : "B");
      assert.ok(
        await page
          .locator(".design-area img")
          .evaluateAll(
            (images) =>
              images.length >= 10 &&
              images.every((i) => i instanceof HTMLImageElement && i.naturalWidth > 0),
          ),
      );
      const status = page.locator(".current-assessment");
      if (width === 1280) {
        await setting(page, "API の応答を60秒").check();
        const stale = await runFestival(page);
        assert.match(await stale.innerText(), /5秒\s+A\s+200 10分/);
        assert.match(await status.innerText(), /2 \/ 3 達成/);
        await setting(page, "API の応答を60秒").uncheck();
        await setting(page, "IAM 認証").uncheck();
        assert.match(await (await runFestival(page)).innerText(), /6秒\s+B\s+200 25分/);
        assert.match(await status.innerText(), /2 \/ 3 達成/);
        await setting(page, "IAM 認証").check();
      }
      const basic = await runFestival(page);
      assert.match(await basic.innerText(), /1秒 B 200 map-v1/);
      const denied = basic.locator(".festival-row").filter({ hasText: /[36]秒 B / });
      assert.equal(await denied.count(), width === 1280 ? 2 : 1);
      for (const row of await denied.all()) {
        assert.match(await row.innerText(), /B 403/);
        assert.match(await row.innerText(), /関数 0回 · 読み取り 0回/);
      }
      assert.match(
        await basic.innerText(),
        width === 1280 ? /CloudFront → AWS WAF で拒否/ : /REST API → AWS WAF で拒否/,
      );
      assert.match(await status.innerText(), /3 \/ 3 達成/);
      await page.getByRole("button", { name: /追加要件に挑戦/ }).click();
      await setting(page, "マップを60秒").uncheck();
      assert.match(await (await runFestival(page)).innerText(), /S3 2回/);
      assert.match(await status.innerText(), /3 \/ 4 達成/);
      await setting(page, "マップを60秒").check();
      const result = await runFestival(page);
      assert.match(await result.innerText(), /Lambda 2回 · 読み取り 2回 · S3 1回/);
      assert.match(await status.innerText(), /4 \/ 4 達成/);
      await page.keyboard.press("Escape");
      await status.locator("summary").first().click();
      await page.getByText("過去の実行 1", { exact: true }).click();
      await page.getByText("過去の実行 1", { exact: true }).click();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await status.scrollIntoViewIfNeeded();
      await page.screenshot({ path: ".verify-evidence/final-" + width + ".png" });
    }),
  );
