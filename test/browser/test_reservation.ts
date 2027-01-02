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
    await page.getByText("設計メモ（任意）").click();
    await page.getByRole("textbox").fill("  先着で受付\n通知先を確認");
    await configureReservation(page, "different");
    await basic.click();
    await page.locator(".lab-log").getByText("通知先に予約がありません", { exact: true }).waitFor();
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
    await page
      .locator("#challenge-controls .sale-count")
      .getByText(/A-0 購入確定/)
      .waitFor();
    await checkCelebration(page, "基本要件クリア！");
    assert.match((await page.locator(".sale-comparison").textContent()) ?? "", /未比較/);
    assert.equal(
      await page.locator(".current-assessment [data-assessment-status=achieved]").count(),
      2,
    );
    assert.equal(await page.locator(".past-assessment [data-assessment-status=unmet]").count(), 1);
    await page.getByRole("button", { name: "ターミナルを開く" }).click();
    const terminal = page.locator(".terminal-panel");
    assert.ok(
      (await terminal.innerText()).includes("決済通知 · DynamoDB T2 · 通知先に予約がありません"),
    );
    assert.ok((await terminal.innerText()).includes("決済通知 · DynamoDB T1 · Aの購入を確定"));
    await terminal.getByRole("button", { name: "閉じる" }).click();
    assert.equal(await page.locator(".sale-note").textContent(), "  先着で受付\n通知先を確認");
    await page.setViewportSize({ width: 375, height: 812 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
    await page.getByText("以前の設計と比べる").click();
    await page.getByRole("button", { name: "この構成に戻す" }).first().click();
    assert.equal(await page.locator('[data-from="payment"]').getAttribute("data-to"), "T2");
    assert.equal(await table.getByLabel("名前").inputValue(), "通知専用");
    await page.getByRole("button", { name: "お題を選び直す" }).click();
    await page.goBack();
    await page.getByText("設計メモ（任意）").waitFor();
  });
});
test("手動で再送と期限後の通知を試し、追加要件の判定を読み上げる", async () => {
  await inBrowser("reservation-manual", async (scene) => {
    const { page } = scene;
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: /限定100個/ }).click();
    await configureReservation(page, "version");
    const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
    await click("追加要件に挑戦する →");
    await page.getByLabel("決済通知で購入を確定する条件").selectOption("valid");
    for (const action of [
      "2人で残り1個に申し込む",
      "5秒 Aの申込を再送",
      "15秒 Aの予約を解放",
      "16秒 Bが予約",
      "20秒 Bの決済成功を通知",
      "30秒 Aの決済成功を通知",
    ])
      await click(action);
    await checkCelebration(page, "追加要件も達成！");
    assert.match(await page.locator(".progress-summary[aria-live=polite]").innerText(), /5 \/ 5/);
    await click("30秒 同じ決済通知を再送（pay-A-0）");
    await page.locator(".lab-log").getByText("処理済みの決済IDのため変更なし").waitFor();
    assert.equal(await page.getByText("pay-A-0 返金要確認", { exact: true }).count(), 1);
  });
});

for (const width of [1280, 375]) {
  test(width + "pxで比較なしで両要件を達成し、任意比較後も購入と判定を保つ", async () => {
    await inBrowser("sale-comparison-" + width, async (scene) => {
      const { page } = scene;
      await page.setViewportSize({ width, height: 812 });
      await openInBrowserMode(scene);
      await page.getByRole("button", { name: /限定100個/ }).click();
      await configureReservation(page, "version");
      const click = async (name: string) => {
        await page.getByRole("button", { name, exact: true }).click();
        await page.locator("#challenge-controls[aria-busy=false]").waitFor();
      };
      assert.equal(await page.getByRole("checkbox").count(), 0);
      assert.deepEqual(
        await page.getByLabel("予約受付での在庫更新").locator("option").allTextContents(),
        ["読み取った在庫数をもとに上書きする", "読み取り後に誰も更新していない場合だけ書き込む"],
      );
      await click("基本実験をまとめて試す");
      await checkCelebration(page, "基本要件クリア！");
      const result = page.locator("#challenge-controls .sale-count");
      const summary = page.locator(".progress-summary");
      assert.match(await result.innerText(), /A-0 購入確定/);
      assert.match(await summary.innerText(), /2 \/ 2/);
      const explanation = page.locator(".sale-lock");
      assert.match(
        await explanation.innerText(),
        /楽観ロック.*Aさんの予約で番号が0から1.*Bさんが読み取った番号は0/s,
      );
      await explanation.scrollIntoViewIfNeeded();
      await explanation.screenshot({ path: ".verify-evidence/lock-" + width + ".png" });
      await click("追加要件に挑戦する →");
      await page.getByLabel("決済通知で購入を確定する条件").selectOption("valid");
      await click("追加実験をまとめて試す");
      await checkCelebration(page, "追加要件も達成！");
      assert.match(await summary.innerText(), /5 \/ 5/);
      const saved = await result.innerText();
      assert.match(saved, /B-16 購入確定.*pay-A-0 返金要確認/s);
      await page.getByText("条件を変えて比べる（任意）").click();
      await click("別の構成で比較する");
      assert.equal(
        await page.locator(".sale-comparison strong").filter({ hasText: "比較済み" }).count(),
        3,
      );
      assert.equal(await result.innerText(), saved);
      assert.match(await summary.innerText(), /5 \/ 5/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      assert.match(await page.locator(".sale-comparison").innerText(), /2人から1人/);
      assert.doesNotMatch((await page.locator("main").textContent()) ?? "", /\u7248/);
      await summary.scrollIntoViewIfNeeded();
      await page.screenshot({ path: ".verify-evidence/ku-sale-" + width + ".png" });
    });
  });
  test(`${width}pxで申込者を決済サービスにつなぎ、予約受付を残したまま切断・再接続する`, async () => {
    await inBrowser("sale-link-" + width, async (scene) => {
      const { page } = scene;
      await page.setViewportSize({ width, height: 812 });
      await openInBrowserMode(scene);
      await page.getByRole("button", { name: /限定100個/ }).click();
      await configureReservation(page, "noCheckout");
      const entry = page.locator("[data-from=buyers][data-to=entry]");
      const checkout = page.locator("[data-from=buyers][data-to=gateway]");
      const run = page.getByRole("button", { name: "基本実験をまとめて試す" });
      const result = page.locator("#challenge-controls .sale-count");
      await run.click();
      await result.getByText("決済は始まっていません。").waitFor();
      assert.match(await page.locator(".progress-summary").innerText(), /申込者から決済サービスへ/);
      if (width === 1280) {
        await resource(page, "buyers")
          .getByRole("button", { name: "つなぐ", exact: true })
          .dragTo(resource(page, "gateway"));
      } else await connect(page, "buyers", "gateway");
      await checkout.waitFor({ timeout: 4000 });
      assert.equal(await entry.count(), 1);
      await run.click();
      await result.getByText(/A-0 購入確定/).waitFor();
      await checkout.getByRole("button").click();
      assert.equal(await checkout.count(), 0);
      assert.equal(await entry.count(), 1);
      await run.click();
      await result.getByText("決済は始まっていません。").waitFor();
      await connect(page, "buyers", "gateway");
      await run.click();
      await result.getByText(/A-0 購入確定/).waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    });
  });
}
