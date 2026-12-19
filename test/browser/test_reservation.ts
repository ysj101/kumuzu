import assert from "node:assert/strict";
import { test } from "node:test";
import { inBrowser, openInBrowserMode, useBrowserSession } from "./browser_harness.ts";

useBrowserSession();
test("予約販売で方式の提示前に初案を記録し、遅延した決済と別案の抽選を比較する", async () => {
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
    await click("申込を受付");
    await click("購入権を割り当てる");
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
    await record.getByText(/購入権の割り当てをまだ観測していません/).waitFor();
    const assessment = record.getByRole("region", { name: "要件ごとの達成状況" });
    assert.equal(await assessment.getAttribute("aria-live"), "polite");
    assert.equal(await assessment.getAttribute("aria-atomic"), "true");
    await click("A・B の申込を受付");
    await click("購入権を割り当てる");
    await record.getByText(/先着でAだけが決済待ち/).waitFor();
    await click("決済成功");
    await record.getByText(/購入権を持つAが購入確定/).waitFor();
  });
});
