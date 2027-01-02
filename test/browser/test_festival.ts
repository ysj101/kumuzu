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
      await page.getByRole("button", { name: "ターミナルを開く" }).click();
      const log = page.locator(".terminal-screen");
      const lines = await log.locator(".terminal-text").allTextContents();
      const latest = lines.slice(
        lines.findLastIndex((line) => line.includes("来場者のアクセスを再現 → 開始")),
      );
      const visits = latest.filter((line) => line.includes("模擬アクセス"));
      assert.equal(visits.length, width === 1280 ? 6 : 5);
      assert.deepEqual(
        latest.filter((line) => line.startsWith("PutItem ")).map((line) => line.split(" → ")[0]),
        ["PutItem kumuzu-festival 待ち時間 10分", "PutItem kumuzu-festival 待ち時間 25分"],
      );
      assert.match(visits[0] ?? "", /0秒 A GET \/map.svg → CloudFront → S3 → 200 map-v1/);
      assert.match(
        visits[1] ?? "",
        /1秒 B GET \/map.svg → CloudFront → キャッシュから配信 → 200 map-v1/,
      );
      const api = width === 1280 ? "CloudFront → Lambda 関数 URL" : "API Gateway (REST API)";
      assert.ok(
        (visits[2] ?? "").includes(
          "2秒 A GET /api/wait → " + api + " → Lambda → DynamoDB → 200 10分",
        ),
      );
      assert.match(visits[3] ?? "", /AWS WAF で拒否 → 403$/);
      assert.match(visits[4] ?? "", /DynamoDB → 200 25分/);
      if (width === 1280) assert.match(visits[5] ?? "", /直通 .*匿名アクセスを拒否 → 403$/);
      assert.equal(
        latest.filter((line) => line.startsWith("GetItem kumuzu-festival → 200 1 件")).length,
        2,
      );
      assert.ok(await log.evaluate((el) => el.scrollWidth <= el.clientWidth));
      await page.screenshot({ path: ".verify-evidence/final-" + width + ".png" });
    }),
  );
