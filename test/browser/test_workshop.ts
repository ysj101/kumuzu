import assert from "node:assert/strict";
import { test } from "node:test";
import { inBrowser, openInBrowserMode, useBrowserSession } from "./browser_harness.ts";

useBrowserSession();

test("ロゴで設計画面と「最後の一撃は誰のもの？」からトップに戻れる", async () => {
  await inBrowser("brand-home", async (scene) => {
    const { page } = scene;
    await page.setViewportSize({ width: 375, height: 812 });
    await openInBrowserMode(scene);
    const home = page.getByRole("button", { name: "KUZUMU トップに戻る" });
    for (const name of [/注文を配送担当/, /最後の一撃は誰のもの？/]) {
      await page.getByRole("button", { name }).click();
      await page.getByRole("button", { name: "お題を選び直す" }).waitFor();
      await home.press("Enter");
      await page.getByRole("heading", { name: "お題", exact: true }).waitFor();
      assert.equal(await page.locator(".app-content").evaluate((el) => el.scrollTop), 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
    }
  });
});

test("狭い画面でデモを試してお題から設計画面に進める", async () => {
  await inBrowser("workshop", async (scene) => {
    const { page } = scene;
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openInBrowserMode(scene);
    const demo = page.getByRole("button", { name: /デモ再生/ });
    assert.doesNotMatch(await demo.innerText(), /デモでメッセージを流す|もう一度流す/);
    assert.match(
      await page.locator(".workshop figcaption").innerText(),
      /お客さん.*Webサーバー.*注文DB/,
    );
    const height = await demo.evaluate((el) => el.getBoundingClientRect().height);
    await demo.click();
    assert.doesNotMatch(await demo.innerText(), /デモでメッセージを流す|もう一度流す/);
    assert.equal(await demo.evaluate((el) => el.getBoundingClientRect().height), height);
    await demo.click();
    await page.getByText(/デモ 2回目/).waitFor({ state: "attached" });
    assert.doesNotMatch(await demo.innerText(), /デモでメッセージを流す|もう一度流す/);
    await page.getByRole("button", { name: "お題を選ぶ" }).click();
    assert.equal(
      await page
        .getByRole("heading", { name: "お題", exact: true })
        .evaluate((el) => el === document.activeElement),
      true,
    );
    assert.equal(await page.locator(".hero").count(), 0);
    assert.ok(
      await page.locator(".challenge-list").evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
    assert.equal(await page.getByRole("button", { name: "自分の要件で始める" }).count(), 0);
    assert.equal(await page.getByRole("textbox", { name: "要件文を貼り付ける" }).count(), 0);
    await page.getByRole("button", { name: "注文を配送担当に知らせる", exact: true }).click();
    await page.getByRole("button", { name: "お題を選び直す" }).waitFor();
    assert.equal(await page.evaluate(() => window.scrollY), 0);
    assert.equal(await page.locator(".app-content").evaluate((el) => el.scrollTop), 0);
  });
});

test("お題一覧を専用画面で開き、再読み込みや課題からの戻る操作でも一覧を表示する", async () => {
  await inBrowser("catalog", async (scene) => {
    const { page, origin } = scene;
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: "お題を選ぶ" }).click();
    assert.equal(page.url(), origin + "/challenges/?mode=browser");
    await page.reload();
    const heading = page.getByRole("heading", { name: "お題", exact: true, level: 1 });
    await heading.waitFor();
    assert.equal(await page.getByRole("button", { name: /デモ再生/ }).count(), 0);
    await page.getByRole("button", { name: /注文を配送担当/ }).click();
    await page.getByRole("button", { name: "お題を選び直す" }).waitFor();
    await page.goBack();
    await heading.waitFor();
    await page.getByRole("button", { name: /トップへ/ }).click();
    await page.getByRole("button", { name: "お題を選ぶ" }).waitFor();
    assert.equal(page.url(), origin + "/?mode=browser");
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

test("長い入力でも受付と受信を別々に読み取れる", async () => {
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
    await page.locator(".request-source button").click();
    await page.getByRole("button", { name: "ここへつなぐ" }).click();
    const payload = "abc".repeat(100);
    await page.getByLabel("流すデータ").fill(payload);
    await page.getByRole("button", { name: "キューへ送信" }).click();
    const history = page.getByRole("region", { name: "実行履歴" });
    const result = page.getByRole("region", { name: "結果を調べる" });
    await history.getByText(/API が受け付けた/).waitFor();
    await result.getByText(/未確認/).waitFor();
    await result.getByRole("button", { name: "受信して調べる" }).click();
    await result.getByText(payload, { exact: true }).waitFor();
    assert.equal(await history.locator("details[open]").count(), 0);
    for (const region of [history, result]) {
      assert.ok(await region.evaluate((el) => el.scrollWidth <= el.clientWidth));
    }
  });
});

test("ブラウザの履歴でお題をたどり、以前の自由入力を履歴から復元する", async () => {
  await inBrowser("challenge-paths", async (scene) => {
    const { page, origin } = scene;
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: /注文を配送担当/ }).click();
    assert.equal(page.url(), origin + "/challenges/orders/?mode=browser");
    await page.goBack();
    await page.getByRole("button", { name: /最後の一撃は誰のもの？/ }).click();
    assert.equal(page.url(), origin + "/challenges/world-boss/design/?mode=browser");
    const title = page.getByRole("heading", {
      level: 1,
      name: "最後の一撃は誰のもの？",
      exact: true,
    });
    await title.waitFor();
    await page.getByRole("button", { name: "対戦例を見る" }).click();
    await title.waitFor();
    assert.equal(page.url(), origin + "/challenges/world-boss/?mode=browser");
    await page.getByRole("button", { name: "構成を自分で試す" }).click();
    assert.equal(page.url(), origin + "/challenges/world-boss/design/?mode=browser");
    await page.goBack();
    await page.getByRole("button", { name: "構成を自分で試す" }).waitFor();
    await page.goForward();
    await page.getByRole("combobox", { name: "実験メニュー" }).waitFor();
    await page.getByRole("button", { name: "お題を選び直す" }).click();
    assert.equal(page.url(), origin + "/?mode=browser");
    // 自由入力を提供していた時の履歴を再現する。
    await page.evaluate(() =>
      window.history.pushState("非公開の要件", "", "/challenges/custom/?mode=browser"),
    );
    await page.reload();
    await page.getByRole("heading", { name: "非公開の要件" }).waitFor();
    await page.goBack();
    await page.goForward();
    await page.getByRole("heading", { name: "非公開の要件" }).waitFor();
  });
});

test("注文データベースの通信条件を経路別に表示し、追加要件の改行を保つ", async () => {
  await inBrowser("database-requirements", async (scene) => {
    const { page } = scene;
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: /注文データベースをインターネットから隠す/ }).click();
    const panel = page.getByRole("complementary", { name: "お題の要件" });
    await panel.getByRole("heading", { name: "通信条件" }).waitFor();
    assert.deepEqual(await panel.locator("dl > div").allInnerTexts(), [
      "インターネット → Web\n443 番に接続できる",
      "インターネット → DB\n5432 番に接続できない",
      "Web → DB\n5432 番に接続できる",
    ]);
    await panel.getByRole("button", { name: /追加要件に挑戦/ }).click();
    for (const width of [1024, 375]) {
      await page.setViewportSize({ width, height: 812 });
      assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth));
      const extra = await panel.locator(".follow-up p").innerText();
      assert.match(extra, /管理画面の 443 番.*\nDB の 5432 番/);
    }
  });
});

test("使い方と判定結果を操作ごとに分けて読める", async () => {
  await inBrowser("guide-and-assessment", async (scene) => {
    const { page } = scene;
    await page.setViewportSize({ width: 375, height: 812 });
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: "使い方" }).click();
    const help = page.getByRole("dialog", { name: "設計の進め方" });
    await help.getByRole("heading", { name: "カードをつなぐ" }).waitFor();
    assert.ok(await help.evaluate((el) => el.scrollWidth <= el.clientWidth));
    await help.getByRole("button", { name: "閉じる" }).click();
    await page.getByRole("button", { name: /注文データベースをインターネットから隠す/ }).click();
    const details = page.locator(".assessment li details").filter({ hasText: "Web:443" });
    await details.locator("summary").click();
    assert.match(await details.innerText(), /\n実通信は未検証です。/);
    assert.ok(await page.locator(".progress-summary p").isVisible());
  });
});
