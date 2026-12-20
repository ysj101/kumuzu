import { checkCelebration, noCelebration } from "./celebration.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Locator } from "playwright";
import { inBrowser, openInBrowserMode, useBrowserSession } from "./browser_harness.ts";

useBrowserSession();

// 根拠は、要件ごとの詳細を開いたときだけ見える
const openAssessments = async (record: Locator): Promise<void> => {
  const closed = record.locator(".assessment details:not([open]) > summary");
  while ((await closed.count()) > 0) await closed.first().click();
};
test("予約販売で初案を記録し、遅延した決済と別案の抽選を比較する", async () => {
  await inBrowser("reservation", async (scene) => {
    const { page } = scene;
    await openInBrowserMode(scene);
    const click = (name: string | RegExp) =>
      page.getByRole("button", { name }).click({ timeout: 8000 });
    await click(/限定100個/);
    assert.equal(new URL(page.url()).pathname, "/challenges/reservation/");
    assert.doesNotMatch(await page.locator("main").innerText(), /30秒/);
    await page
      .getByText(/99個は購入確定済み/)
      .first()
      .waitFor();
    await page.getByRole("textbox").fill("先着を優先し、DBで予約");
    await click("設計を記録して試す");
    await click("即時確保");
    await click("即時確保の接続を構成図から削除");
    assert.equal(await page.getByRole("button", { name: /申込を受付/ }).count(), 0);
    await click("即時確保");
    await click("申込を受付");
    await click("購入権を割り当てる");
    const extra = page.getByText(/^追加要件：再送/);
    assert.equal(await extra.count(), 0);
    await click("追加要件を開く");
    await extra.waitFor();
    await click("基本要件に戻る");
    assert.equal(await extra.count(), 0);
    await click("追加要件を開く");
    await click("同じ申込を再送");
    await click("15秒経過");
    await click("次の人に割り当てる");
    await click("決済成功");
    await click("30秒後");
    await page.getByText("返金要確認", { exact: true }).waitFor({ timeout: 5000 });
    await page.getByText(/確定 100.*確保中 0.*残り 0/).waitFor();
    await click("記録を残して別案を試す");
    await page.getByRole("textbox").fill("速度差をなくすため応募をまとめる");
    await click("設計を記録して試す");
    await click("締切後に抽選");
    await click("申込を受付");
    await click("購入権を割り当てる");
    await click("決済失敗");
    await page
      .getByRole("region", { name: "締切後に抽選の記録" })
      .getByText(/確定 99.*確保中 0.*残り 1/)
      .waitFor();
    await page.getByText("先着を優先し、DBで予約").waitFor();
    await page.setViewportSize({ width: 375, height: 812 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
    await click("お題を選び直す");
    await page.goBack();
    await page.getByRole("textbox").waitFor();
  });
});

test("#204 #205 #206: 通常決済後に判定を残し、同方式の新しい実行で追加要件を達成する", async () => {
  await inBrowser("reservation-assessment-retry", async (scene) => {
    const { page } = scene;
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: /限定100個/ }).click();
    const click = (name: string | RegExp) =>
      page.getByRole("button", { name, exact: typeof name === "string" }).click({ timeout: 8000 });
    await page.getByRole("textbox").fill("同じ設計で比較する");
    await click("設計を記録して試す");
    await click("即時確保");
    const current = page.locator(".sale-record").first();
    await current.getByText("基本要件：残り1個の購入権", { exact: true }).waitFor();
    await openAssessments(current);
    const firstId = await current.getByText(/^実行ID:/).innerText();
    assert.match(await current.innerText(), /購入権の割り当てをまだ確認できていません/);
    const assessment = current.getByRole("region", { name: "要件ごとの達成状況" });
    assert.equal(await assessment.locator(".progress-summary").getAttribute("aria-live"), "polite");
    assert.equal(await assessment.locator(".progress-summary").getAttribute("aria-atomic"), "true");

    // 同じイベントループ内の連続クリックでも操作を二度送らない。
    await page
      .getByRole("button", { name: "A・B の申込を受付", exact: true })
      .evaluate((button) => {
        if (!(button instanceof HTMLButtonElement)) throw new Error("申込ボタンではありません");
        button.click();
        button.click();
      });
    await page.getByRole("button", { name: "購入権を割り当てる", exact: true }).waitFor();
    assert.equal(await current.locator("tbody tr").count(), 2);
    await click("購入権を割り当てる");
    await current.getByText(/先着で A だけが決済待ち/).waitFor();
    await click("決済成功");
    await current.getByText(/A の購入が確定/).waitFor();
    await checkCelebration(page, "基本要件クリア！", "auto");
    await click("追加要件を開く");
    await current
      .getByText("追加要件：再送・期限切れ・再割り当て後の遅延通知", { exact: true })
      .waitFor();
    await openAssessments(current);
    await current.getByText(/操作3は期待する再送と異なる順序/).waitFor();
    await noCelebration(page);
    const archivedText = await current.locator(".assessment > ul").innerText();

    await click("記録を残して同じ方式で再挑戦");
    const records = page.locator(".sale-record");
    assert.equal(await records.count(), 2);
    assert.equal(await records.nth(1).locator("[aria-live], [role=status]").count(), 0);
    await openAssessments(current);
    await openAssessments(records.nth(1));
    assert.notEqual(await current.getByText(/^実行ID:/).innerText(), firstId);
    assert.equal(await records.nth(1).locator(".assessment > ul").innerText(), archivedText);
    assert.match(await current.innerText(), /確定 99.*確保中 0.*残り 1/);
    assert.match(await current.innerText(), /全7手順のうち0手順/);
    await page.getByRole("heading", { name: "追加要件", exact: true }).waitFor();
    await click("A・B の申込を受付");
    await click("購入権を割り当てる");
    await click("同じ申込を再送");
    await click("15秒経過・予約期限切れ");
    await click("次の人に割り当てる");
    await click("決済成功");
    await noCelebration(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 375, height: 812 });
    await click("30秒後に成功通知");
    const banner = page.locator(".celebration");
    await banner.waitFor({ timeout: 5000 });
    assert.equal(await banner.evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
    await checkCelebration(page, "追加要件も達成！");
    await current.getByText(/A が申込を再送しても、状態は変わりませんでした/).waitFor();
    assert.match(await current.innerText(), /B の購入が確定したあと.*\nA は「返金要確認」/);
    assert.equal(await records.nth(1).locator(".assessment > ul").innerText(), archivedText);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
    await click("記録を残して同じ方式で再挑戦");
    assert.equal(await records.count(), 3);
    await noCelebration(page);
    await openAssessments(current);
    assert.match(await current.innerText(), /全7手順のうち0手順/);
    assert.doesNotMatch(await current.innerText(), /B の購入が確定したあと/);
  });
});

test("#204: 購入権と購入確定の判定を操作後に読み上げる", async () => {
  await inBrowser("reservation-basic-assessment", async (scene) => {
    const { page } = scene;
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: /限定100個/ }).click();
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click({ timeout: 8000 });
    await page.getByRole("textbox").fill("先着の購入権を確認する");
    await click("設計を記録して試す");
    await click("即時確保");
    const record = page.locator(".sale-record").first();
    await record.getByText("基本要件：残り1個の購入権", { exact: true }).waitFor();
    await openAssessments(record);
    await record.getByText(/購入権の割り当てをまだ確認できていません/).waitFor();
    const assessment = record.getByRole("region", { name: "要件ごとの達成状況" });
    assert.equal(await assessment.locator(".progress-summary").getAttribute("aria-live"), "polite");
    assert.equal(await assessment.locator(".progress-summary").getAttribute("aria-atomic"), "true");
    await click("A・B の申込を受付");
    await click("購入権を割り当てる");
    await record.getByText(/先着で A だけが決済待ち/).waitFor();
    await click("決済成功");
    await record.getByText(/A の購入が確定/).waitFor();
  });
});
