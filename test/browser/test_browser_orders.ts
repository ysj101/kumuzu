import { checkCelebration, noCelebration } from "./celebration.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Locator, Page } from "playwright";
import { inBrowser, openInBrowserMode, useBrowserSession } from "./browser_harness.ts";

useBrowserSession();

const APPLY_TIMEOUT_MS = 60_000;

const ordersPage = (page: Page) => {
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const result = page.getByRole("region", { name: "結果を調べる" });
  const queueRow = (name: string) =>
    result.locator("li.queue-row", { has: page.locator(".queue-row-name", { hasText: name }) });
  const add = async (kind: string, name: string): Promise<Locator> => {
    await button(kind).click();
    const field = page
      .getByRole("article", { name: new RegExp(`^${kind}`) })
      .last()
      .getByLabel("名前");
    await field.fill(name);
    await field.press("Enter");
    const named = page.getByRole("article", { name: `${kind} ${name}` });
    await named.getByText(/利用可能/).waitFor({ timeout: APPLY_TIMEOUT_MS });
    return named;
  };
  const connect = async (from: Locator, to: Locator, connectedCount: number) => {
    await from.getByRole("button", { name: "つなぐ" }).click();
    await to.getByRole("button", { name: "ここへつなぐ" }).click();
    await page
      .getByText("購読中", { exact: true })
      .nth(connectedCount - 1)
      .waitFor({ timeout: APPLY_TIMEOUT_MS });
  };
  const publish = async (orderId: string) => {
    await page.getByLabel("流すデータ").fill(JSON.stringify({ orderId }));
    const accepted = page.getByText(/API が受け付けた/);
    const before = await accepted.count();
    await button("トピックへ発行").click();
    await accepted.nth(before).waitFor();
  };
  const receive = async (queue: string): Promise<string> => {
    const receives = page.locator(".run-entry[data-kind=receive]");
    const before = await receives.count();
    await queueRow(queue).getByRole("button", { name: "受信して調べる" }).click();
    await receives.nth(before).waitFor();
    await queueRow(queue)
      .getByText(/に調べた結果/)
      .waitFor();
    return queueRow(queue).locator(".fact").innerText();
  };
  const observationOf = (queue: string) => queueRow(queue).getAttribute("data-observation");
  return { button, add, connect, publish, receive, observationOf };
};

test("ブラウザ内で、注文を発行して受信し、監査キューを足すと両方に同じ注文が届き、線を外すと届かない", async () => {
  await inBrowser("orders", async (scene) => {
    const { page } = scene;
    const orders = ordersPage(page);
    await openInBrowserMode(scene);
    await orders.button(/注文を配送担当に知らせる/).click();
    const topic = await orders.add("SNS トピック", "orders");
    const shipping = await orders.add("SQS キュー", "shipping");
    await topic.getByRole("button", { name: "つなぐ" }).dragTo(shipping);
    await page.getByText("購読中").first().waitFor({ timeout: APPLY_TIMEOUT_MS });

    const roles = page.getByRole("region", { name: "判定対象" });
    const assessment = page.getByRole("region", { name: "要件ごとの達成状況" });
    const statusOf = (title: string) =>
      assessment
        .getByRole("listitem")
        .filter({ has: page.locator(".assessment-title", { hasText: title }) })
        .getAttribute("data-assessment-status");
    assert.doesNotMatch(await roles.innerText(), /監査|追加要件/);
    assert.doesNotMatch(await assessment.innerText(), /追加要件/);
    assert.equal(await orders.button("トピックへ発行").count(), 0);
    await page.locator(".request-source button").dragTo(topic);
    assert.equal(await roles.locator("select").count(), 0);
    const first = `browser-test-${Date.now()}-1`;
    await orders.publish(first);
    await noCelebration(page);
    assert.equal(await orders.observationOf("shipping"), "unobserved");
    assert.match(await orders.receive("shipping"), new RegExp(first));
    await checkCelebration(page, "基本要件クリア！", "escape");
    assert.equal(await statusOf("基本要件"), "achieved");
    assert.doesNotMatch(await roles.innerText(), /監査|追加要件/);
    assert.doesNotMatch(await assessment.innerText(), /追加要件/);

    await page.getByRole("button", { name: "追加要件に挑戦する →" }).click();
    const stepTwo = page.getByRole("heading", { name: "追加要件" });
    await stepTwo.waitFor();
    assert.match(await roles.innerText(), /監査/);
    assert.equal(await statusOf("基本要件"), "achieved");
    assert.equal(page.url(), scene.origin + "/challenges/orders/follow-up/?mode=browser");
    assert.match(await page.getByLabel("流すデータ").inputValue(), new RegExp(first));
    await page.goBack();
    await orders.button("追加要件に挑戦する →").waitFor();
    assert.equal(await stepTwo.count(), 0);
    assert.doesNotMatch(await roles.innerText(), /監査|追加要件/);
    assert.doesNotMatch(await assessment.innerText(), /追加要件/);
    await noCelebration(page);
    await page.goForward();
    await stepTwo.waitFor();
    await orders.button("← STEP 1 に戻る").click();
    assert.equal(page.url(), scene.origin + "/challenges/orders/?mode=browser");
    await orders.button("追加要件に挑戦する →").click();
    const audit = await orders.add("SQS キュー", "audit");
    await orders.connect(topic, audit, 2);
    const select = roles.getByRole("combobox", { name: "配送" });
    assert.equal(await statusOf("基本要件"), "achieved");
    assert.match(await select.locator("option:checked").innerText(), /shipping/);
    assert.equal(await statusOf("追加要件"), "unobserved");
    await select.selectOption("");
    await assessment
      .locator("..")
      .getByText(/配送先が未選択です/)
      .waitFor();
    await orders.publish("no-pause");
    await orders.receive("shipping");
    await orders.receive("audit");
    assert.equal(await statusOf("基本要件"), "unobserved");
    await select.selectOption({ index: 1 });
    assert.equal(await statusOf("基本要件"), "achieved");
    assert.equal(await statusOf("追加要件"), "unmet");
    await noCelebration(page);
    await orders.button("監査の受信を停止").click();
    assert.ok(await orders.button("監査の受信を停止中").isDisabled());
    assert.equal(await roles.locator("select").count(), 1);
    const second = `browser-test-${Date.now()}-2`;
    await orders.publish(second);
    assert.match(await orders.receive("shipping"), new RegExp(second));
    assert.equal(await orders.observationOf("audit"), "unobserved");
    assert.equal(await statusOf("基本要件"), "achieved");
    assert.equal(await statusOf("追加要件"), "unobserved");
    await orders.button("監査の受信を再開").click();
    assert.match(await orders.receive("audit"), new RegExp(second));

    assert.equal(await statusOf("追加要件"), "achieved");
    await checkCelebration(page, "追加要件も達成！");
    await orders.button("← STEP 1 に戻る").click();
    assert.equal(await orders.button("監査の受信を停止").count(), 0);
    await orders.button("追加要件に挑戦する →").click();
    assert.equal(await statusOf("追加要件"), "achieved");
    await noCelebration(page);
    const history = page.getByRole("region", { name: "実行履歴" });
    await history.getByText(first).first().waitFor();
    assert.equal(await history.locator("details").count(), 0);

    await page
      .locator(".connection-label", { hasText: "audit" })
      .getByRole("button", { name: "orders から audit への接続を構成図から削除" })
      .click();
    assert.equal(await orders.observationOf("audit"), "unobserved");
    assert.equal(await select.count(), 0);
    assert.equal(await orders.observationOf("shipping"), "observed");
    const result = page.getByRole("region", { name: "結果を調べる" });
    assert.equal(await result.getByText(second).count(), 1);
    const third = `browser-test-${Date.now()}-3`;
    await orders.publish(third);
    assert.match(await orders.receive("shipping"), new RegExp(third));
    const auditAfterRemoving = await orders.receive("audit");
    assert.doesNotMatch(auditAfterRemoving, new RegExp(third));
    assert.match(auditAfterRemoving, /メッセージは無かった/);

    await orders.button("← STEP 1 に戻る").click();
    assert.equal(await statusOf("基本要件"), "achieved");
    await orders.button("ユーザーリクエストから orders への接続を構成図から削除").click();
    assert.equal(await orders.button("トピックへ発行").count(), 0);
    await page.locator(".request-source button").dragTo(topic);
    assert.notEqual(await statusOf("基本要件"), "achieved");
    await topic.getByRole("button", { name: "ordersを構成図から削除" }).click();
    assert.equal(await orders.observationOf("shipping"), "unobserved");
    assert.equal(await result.getByText(third).count(), 0);
    assert.equal(await orders.observationOf("audit"), "observed");
    assert.match(await orders.receive("shipping"), /メッセージは無かった/);
    await shipping.getByRole("button", { name: "shippingを構成図から削除" }).click();
    assert.equal(await result.getByText("shipping").count(), 0);
    assert.equal(await result.getByRole("button", { name: "受信して調べる" }).count(), 1);
    await history.locator(".run-entry[data-kind=receive]").getByText(third).first().waitFor();
  });
});

test("注文入門では第1問だけお手本を表示し、配送キューを引き継いで監査を追加できる", async () => {
  await inBrowser("orders-guide", async (scene) => {
    const { page, origin } = scene;
    const orders = ordersPage(page);
    const { button } = orders;
    await page.setViewportSize({ width: 375, height: 812 });
    await openInBrowserMode(scene);
    await button("初めての人はここから").click();
    await page.getByRole("region", { name: "お手本の構成図" }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
    assert.equal(await page.locator(".node-card").count(), 0);
    assert.equal(await button("配送担当に直接知らせる").count(), 0);
    await page.locator(".order-example summary").click();
    await button("注文する").click();
    await page
      .locator(".example-actions")
      .getByText("注文がWebサーバーに届いていません。", { exact: true })
      .waitFor();
    await button("EC2").click();
    const web = page.getByRole("article", { name: /EC2 web-1/ });
    const db = page.getByRole("article", { name: /RDS db-1/ });
    const link = async (from: Locator, to: Locator) => {
      await from.getByRole("button", { name: "つなぐ", exact: true }).click();
      await to.getByRole("button", { name: "ここへつなぐ" }).click();
    };
    await link(page.locator(".request-source"), web);
    await button("注文する").click();
    await page
      .locator(".example-actions")
      .getByText(/保存先がないので/)
      .waitFor();
    assert.equal(await button(/第2問へ/).count(), 0);
    await button("RDS").click();
    await link(web, db);
    const serverId = await web.getAttribute("data-node-id");
    const dbId = await db.getAttribute("data-node-id");
    await button("注文する").click();
    await page.getByText(/保存済み.*1件/).waitFor();
    const field = page.getByRole("textbox", { name: "注文ID" });
    await field.fill("unknown");
    await button("注文を照会する").click();
    await page.getByText("この注文IDは注文DBにありません。").waitFor();
    assert.equal(await button(/第2問へ/).count(), 0);
    await field.fill("A-001");
    await button("注文を照会する").click();
    await button(/web-1 から db-1 への接続を構成図から削除/).click();
    assert.equal(await button(/第2問へ/).count(), 0);
    await link(web, db);
    assert.equal(await button(/第2問へ/).count(), 0);
    await button("もう1件注文する").click();
    await button("注文を照会する").click();
    await button(/第2問へ/).click();
    assert.equal(await web.getAttribute("data-node-id"), serverId);
    assert.equal(await db.getAttribute("data-node-id"), dbId);
    await button("配送担当に直接知らせる").click();
    await page.getByText(/配送担当が応答しません/).waitFor();
    await button("ターミナルを開く").click();
    const log = await page.getByRole("log").innerText();
    assert.match(log, /画面内.*#1 EC2 注文の受付 → 未接続/s);
    assert.match(log, /#2 RDS 注文の保存 → 未接続/);
    assert.match(log, /#3 EC2 注文の受付 → 完了.*#3 RDS 注文の保存 → 完了/s);
    assert.match(log, /#4 RDS 注文の検索 → 該当なし/);
    assert.match(log, /#5 RDS 注文の検索 → 完了/);
    assert.match(log, /配送担当 依頼の受付 → 応答なし/);
    assert.doesNotMatch(log, /unknown|A-001/);
    await page.locator(".terminal-header button").click();
    await page.setViewportSize({ width: 1280, height: 812 });
    assert.equal(await page.locator(".order-example").count(), 0);
    assert.equal(await button("SNS トピック").count(), 0);
    const shipping = await orders.add("SQS キュー", "shipping");
    await link(web, shipping);
    await button("キューへ送信").click();
    await button("配送の受信を再開").waitFor();
    assert.ok(await button("受信して調べる").isDisabled());
    assert.equal(await button(/第3問へ/).count(), 0);
    await button("配送の受信を再開").click();
    assert.match(await orders.receive("shipping"), /A-002/);
    await button(/第3問へ/).click();
    assert.equal(await page.locator(".order-example").count(), 0);
    assert.equal(await orders.observationOf("shipping"), "observed");
    assert.equal(await web.getAttribute("data-node-id"), serverId);
    assert.equal(await db.getAttribute("data-node-id"), dbId);
    await button(/web-1 から shipping への接続を構成図から削除/).click();
    const topic = await orders.add("SNS トピック", "orders");
    await link(web, topic);
    const audit = await orders.add("SQS キュー", "audit");
    await orders.connect(topic, shipping, 1);
    await orders.connect(topic, audit, 2);
    await page.getByRole("combobox", { name: "配送" }).selectOption({ index: 1 });
    await button("監査の受信を停止").click();
    assert.equal(await page.getByLabel("流すデータ").inputValue(), '{"orderId":"A-002"}');
    await button("トピックへ発行").click();
    await page
      .getByText(/API が受け付けた/)
      .nth(1)
      .waitFor();
    assert.match(await orders.receive("shipping"), /A-002/);
    assert.equal(await page.getByText("注文入門をクリア！").count(), 0);
    await button("監査の受信を再開").click();
    assert.match(await orders.receive("audit"), /A-002/);
    await page.getByText("注文入門をクリア！").waitFor();
    const publish = button("トピックへ発行");
    await orders.button("構成図をリセット").click();
    await orders.button("リセットする").click();
    await page.getByText("0 要素 / 0 接続").waitFor();
    assert.equal(page.url(), origin + "/challenges/orders/guide/audit/?mode=browser");
    assert.doesNotMatch(
      await page.getByRole("region", { name: "結果を調べる" }).innerText(),
      /A-002/,
    );
    assert.match(await page.getByRole("region", { name: "実行履歴" }).innerText(), /A-002/);
    assert.equal(await publish.count(), 0);
  });
});

test("配送と監査を再度調べて空でも、同じ注文で達成した判定を残す", async () => {
  await inBrowser("orders-empty", async (scene) => {
    const { page } = scene;
    const orders = ordersPage(page);
    await openInBrowserMode(scene);
    await orders.button(/注文を配送担当に知らせる/).click();
    await orders.button("追加要件に挑戦する →").click();
    const topic = await orders.add("SNS トピック", "orders");
    const shipping = await orders.add("SQS キュー", "shipping");
    const audit = await orders.add("SQS キュー", "audit");
    await page.locator(".request-source button").dragTo(topic);
    await orders.connect(topic, shipping, 1);
    await orders.connect(topic, audit, 2);
    const select = page.getByRole("combobox", { name: "配送" });
    assert.equal(await select.inputValue(), "");
    await select.selectOption({ index: 1 });
    await orders.button("監査の受信を停止").click();
    await orders.publish("A-001");
    await orders.receive("shipping");
    await orders.button("監査の受信を再開").click();
    await orders.receive("audit");
    const achieved = page.locator('[data-assessment-status="achieved"]');
    assert.equal(await achieved.count(), 2);
    await checkCelebration(page, "追加要件も達成！");
    for (const queue of ["shipping", "audit"]) {
      await orders.receive(queue);
      await page
        .locator(".queue-row", { hasText: queue })
        .getByText(/メッセージは無かった/)
        .waitFor();
      assert.equal(await achieved.count(), 2);
      await noCelebration(page);
    }
    await orders.publish("A-002");
    assert.equal(await achieved.count(), 0);
  });
});
