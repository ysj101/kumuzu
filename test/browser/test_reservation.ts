import assert from "node:assert/strict";
import { test } from "node:test";
import { inBrowser, openInBrowserMode, useBrowserSession } from "./browser_harness.ts";
import { configureReservation, connect, resource } from "./reservationPage.ts";
import { checkCelebration, noCelebration } from "./celebration.ts";
useBrowserSession();
test("誤接続を直し、同じ入力で再実行して前の判定と比較する", async () => {
  await inBrowser("reservation-repair", async (scene) => {
    const { page } = scene;
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: /限定100個/ }).click();
    const basic = page.getByRole("button", { name: "基本実験をまとめて試す" });
    assert.ok(await basic.isDisabled());
    await page.getByRole("textbox").fill("  先着で受付\n通知先を確認");
    await configureReservation(page, "different");
    await basic.click();
    await page.getByText("通知先に予約がありません", { exact: true }).waitFor();
    await noCelebration(page);
    const table = resource(page, "T2");
    const name = table.getByLabel("名前");
    await name.fill("通知専用");
    await name.press("Enter");
    assert.equal(
      await page.locator(".current-assessment [data-assessment-status=unmet]").count(),
      1,
    );
    await page.locator('[data-from="payment"]').getByRole("button").click();
    await connect(page, "payment", "T1");
    assert.equal(await page.locator(".current-assessment [data-assessment-status]").count(), 0);
    await basic.click();
    await checkCelebration(page, "基本要件クリア！");
    assert.equal(
      await page.locator(".current-assessment [data-assessment-status=achieved]").count(),
      2,
    );
    assert.equal(await page.locator(".past-assessment [data-assessment-status=unmet]").count(), 1);
    assert.equal(await page.locator(".sale-note").textContent(), "  先着で受付\n通知先を確認");
    await page.setViewportSize({ width: 375, height: 812 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
    await page.getByRole("button", { name: "この構成に戻す" }).click();
    assert.equal(await page.locator('[data-from="payment"]').getAttribute("data-to"), "T2");
    assert.equal(await table.getByLabel("名前").inputValue(), "通知専用");
    await page.getByRole("button", { name: "お題を選び直す" }).click();
    await page.goBack();
    await page.getByRole("textbox").waitFor();
  });
});
test("手動で再送と期限後の通知を試し、追加要件の判定を読み上げる", async () => {
  await inBrowser("reservation-manual", async (scene) => {
    const { page } = scene;
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: /限定100個/ }).click();
    await configureReservation(page, "safe");
    const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
    for (const action of [
      "追加要件に挑戦する →",
      "2人で残り1個に申し込む",
      "同じ申込を再送",
      "15秒で予約を解放",
      "次の人が予約",
      "決済成功を通知",
      "30秒後に先の人の成功を通知",
    ])
      await click(action);
    await checkCelebration(page, "追加要件も達成！");
    assert.match(await page.locator(".progress-summary[aria-live=polite]").innerText(), /3 \/ 3/);
    await click("同じ決済通知を再送");
    await page.getByText("処理済みの決済IDのため変更なし").waitFor();
    assert.equal(await page.getByText("pay-A-0 返金要確認", { exact: true }).count(), 1);
  });
});
