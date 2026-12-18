import assert from "node:assert/strict";
import { test } from "node:test";
import { inBrowser, openInBrowserMode, useBrowserSession } from "./browser_harness.ts";

useBrowserSession();

test("ロゴで設計画面と世界ボス戦からトップに戻れる", async () => {
  await inBrowser("brand-home", async (scene) => {
    const { page } = scene;
    await page.setViewportSize({ width: 375, height: 812 });
    await openInBrowserMode(scene);
    const home = page.getByRole("button", { name: "KUZUMU トップに戻る" });
    for (const name of [/注文を配送担当/, /世界ボス戦/]) {
      await page.getByRole("button", { name }).click();
      await page.getByRole("button", { name: "お題を選び直す" }).waitFor();
      await home.press("Enter");
      await page.getByRole("heading", { name: "収録お題" }).waitFor();
      assert.equal(await page.evaluate(() => window.scrollY), 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
    }
  });
});

test("狭い画面でデモと要件入力を使い、設計画面に進める", async () => {
  await inBrowser("workshop", async (scene) => {
    const { page } = scene;
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openInBrowserMode(scene);
    const demo = page.getByRole("button", { name: /デモ再生/ });
    const hint = demo.getByText("デモでメッセージを流す");
    await hint.waitFor();
    const height = await demo.evaluate((el) => el.getBoundingClientRect().height);
    await demo.click();
    await hint.waitFor({ state: "hidden" });
    assert.doesNotMatch(await demo.innerText(), /もう一度流す/);
    assert.equal(await demo.evaluate((el) => el.getBoundingClientRect().height), height);
    await demo.click();
    await page.getByText(/デモ 2回目/).waitFor({ state: "attached" });
    assert.doesNotMatch(await demo.innerText(), /もう一度流す/);
    await page.getByRole("button", { name: "お題を選ぶ" }).click();
    assert.equal(
      await page
        .getByRole("heading", { name: "収録お題" })
        .evaluate((el) => el === document.activeElement),
      true,
    );
    await page.getByRole("button", { name: "自分の要件で始める" }).click();
    await page.keyboard.type("My notification");
    await page.getByRole("button", { name: "この要件で設計を始める" }).click();
    await page.getByRole("heading", { name: "My notification" }).waitFor();
    assert.equal(await page.evaluate(() => window.scrollY), 0);
  });
});

test("狭い画面でもサービスと接続は構成図の中でスクロールできる", async () => {
  await inBrowser("canvas-mobile", async (scene) => {
    const { page } = scene;
    await page.setViewportSize({ width: 375, height: 812 });
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: /注文を配送担当/ }).click();
    const canvas = page.getByRole("region", { name: "構成" });
    await canvas.getByRole("button", { name: "SNS トピック" }).click();
    await canvas.getByRole("button", { name: "SQS キュー" }).click();
    await canvas
      .getByRole("article", { name: /SNS/ })
      .getByRole("button", { name: "つなぐ" })
      .click();
    await canvas.getByRole("button", { name: "ここへつなぐ" }).click();
    await canvas.getByText("2 要素 / 1 接続").waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
    assert.ok(
      await canvas.locator(".canvas-scroll").evaluate((el) => el.scrollWidth > el.clientWidth),
    );
  });
});

test("長い入力でも受付と受信を別々に読み取れ、実行時の構成を開ける", async () => {
  await inBrowser("history-mobile", async (scene) => {
    const { page } = scene;
    await page.setViewportSize({ width: 375, height: 812 });
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: /注文を配送担当/ }).click();
    await page.getByRole("button", { name: "SQS キュー" }).click();
    await page
      .getByText(/利用可能/)
      .first()
      .waitFor();
    const payload = "abc".repeat(100);
    await page.getByLabel("流すデータ").fill(payload);
    await page.getByRole("button", { name: "キューへ送信" }).click();
    const history = page.getByRole("region", { name: "実行履歴" });
    const result = page.getByRole("region", { name: "結果を調べる" });
    await history.getByText(/API が受け付けた/).waitFor();
    await result.getByText(/未確認/).waitFor();
    await result.getByRole("button", { name: "受信して調べる" }).click();
    await result.getByText(payload, { exact: true }).waitFor();
    await history.getByText("現在と同じ構成で実行").first().click();
    for (const region of [history, result]) {
      assert.ok(await region.evaluate((el) => el.scrollWidth <= el.clientWidth));
    }
  });
});

test("ブラウザの履歴でお題をたどり、モードを維持して要件をURLに載せず復元する", async () => {
  await inBrowser("challenge-paths", async (scene) => {
    const { page, origin } = scene;
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: /注文を配送担当/ }).click();
    assert.equal(page.url(), origin + "/challenges/orders/?mode=browser");
    await page.goBack();
    await page.getByRole("button", { name: /世界ボス戦/ }).click();
    assert.equal(page.url(), origin + "/challenges/world-boss/?mode=browser");
    await page.getByRole("button", { name: "構成を自分で試す" }).click();
    assert.equal(page.url(), origin + "/challenges/world-boss/design/?mode=browser");
    await page.goBack();
    await page.getByRole("button", { name: "構成を自分で試す" }).waitFor();
    await page.goForward();
    await page.getByRole("button", { name: "参照の同期構成を読み込む" }).waitFor();
    await page.getByRole("button", { name: "お題を選び直す" }).click();
    assert.equal(page.url(), origin + "/?mode=browser");
    await page.getByRole("textbox", { name: "要件文を貼り付ける" }).fill("非公開の要件");
    await page.getByRole("button", { name: "この要件で設計を始める" }).click();
    assert.equal(page.url(), origin + "/challenges/custom/?mode=browser");
    await page.reload();
    await page.getByRole("heading", { name: "非公開の要件" }).waitFor();
    await page.goBack();
    await page.goForward();
    await page.getByRole("heading", { name: "非公開の要件" }).waitFor();
  });
});
