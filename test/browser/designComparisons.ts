import { configureReservation } from "./reservationPage.ts";
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { ordersPage } from "./ordersPage.ts";

type Variant = {
  design: string;
  configure: (page: Page) => Promise<void>;
  expected: string;
};

export type DesignComparison = {
  path: string;
  open: (page: Page) => Promise<void>;
  variants: [Variant, Variant];
  // 入力と観測は両構成で共有し、どちらを組んだかを渡さない。
  runAndObserve: (page: Page) => Promise<string>;
};

const configureOrders = async (page: Page, subscribeAudit: boolean) => {
  const orders = ordersPage(page);
  const topic = await orders.add("SNS トピック", "orders");
  const shipping = await orders.add("SQS キュー", "shipping");
  const audit = await orders.add("SQS キュー", "audit");
  await orders.connect(topic, shipping, 1);
  if (subscribeAudit) await orders.connect(topic, audit, 2);
  await page.locator(".request-source button").dragTo(topic);
};

export const comparisons: DesignComparison[] = [
  {
    path: "challenges/orders/",
    open: async (page) =>
      ordersPage(page)
        .button(/注文を配送担当に知らせる/)
        .click(),
    variants: [
      {
        design: "配送だけがSNSを購読",
        configure: (page) => configureOrders(page, false),
        expected: "空",
      },
      {
        design: "監査のSQSも同じSNSを購読",
        configure: (page) => configureOrders(page, true),
        expected: "A-001",
      },
    ],
    async runAndObserve(page) {
      const orders = ordersPage(page);
      await orders.publish("A-001");
      assert.match(await orders.receive("shipping"), /A-001/);
      const audit = await orders.receive("audit");
      if (audit.includes("A-001")) return "A-001";
      assert.match(audit, /メッセージは無かった/);
      return "空";
    },
  },
];
const reservation = {
  path: "challenges/reservation/",
  open: async (page: Page) => page.getByRole("button", { name: /限定100個/ }).click(),
};
const guarded = {
  design: "予約受付で楽観ロックを使う",
  configure: (page: Page) => configureReservation(page, "version"),
  expected: "A-0 購入確定",
};
async function purchase(page: Page, extra = false) {
  const button = page.getByRole("button", { name: /実験をまとめて試す/ });
  await button.click();
  const area = page.locator(".sale-record");
  await area.locator('[data-state="current"]').waitFor();
  const saved = await area.locator(".sale-count").innerText();
  const log = await area.locator(".lab-log").innerText();
  if (saved.includes("B-16 購入確定")) {
    assert.match(log, /返金要確認/);
    if ((await area.locator('[data-assessment-status="unmet"]').count()) === 2)
      return "15秒と18秒に誤確定";
    assert.equal(await area.locator('[data-assessment-status="achieved"]').count(), 5);
    return "Bの購入を維持";
  }
  if (saved.includes("A-0 購入確定")) {
    if (extra) assert.match(log, /30秒後/);
    return "A-0 購入確定";
  }
  assert.match(log, /通知先に予約がありません/);
  return "未確定";
}
const paymentVariant = (valid: boolean): Variant => ({
  design: valid ? "予約IDと期限を照合" : "予約中かだけを確認",
  async configure(page) {
    await configureReservation(page, "version");
    await page.getByRole("button", { name: "追加要件に挑戦する →" }).click();
    await page.getByLabel("決済通知で購入を確定する条件").selectOption(valid ? "valid" : "held");
  },
  expected: valid ? "Bの購入を維持" : "15秒と18秒に誤確定",
});
comparisons.push(
  {
    ...reservation,
    variants: [
      {
        design: "無条件で更新",
        configure: (page) => configureReservation(page, "none"),
        expected: "2件",
      },
      { ...guarded, expected: "1件" },
    ],
    async runAndObserve(page) {
      await page.getByRole("button", { name: "2人で残り1個に申し込む" }).click();
      await page.locator(".lab-log").waitFor();
      const count = await page
        .locator(".lab-log")
        .getByText(/→ 予約成功/)
        .count();
      const explanation = page.locator(".sale-lock");
      assert.match(
        await explanation.innerText(),
        count === 2 ? /Bさんの予約がAさんの予約を上書き/ : /Aさんの予約が守られました/,
      );
      assert.doesNotMatch((await page.locator("main").textContent()) ?? "", /\u7248/);
      return count + "件";
    },
  },
  {
    ...reservation,
    variants: [paymentVariant(false), paymentVariant(true)],
    runAndObserve: (page) => purchase(page, true),
  },
  {
    ...reservation,
    variants: [
      {
        design: "通知先は別テーブル",
        configure: (page) => configureReservation(page, "different"),
        expected: "未確定",
      },
      guarded,
    ],
    runAndObserve: (page) => purchase(page),
  },
);

async function configureAuditLesson(page: Page, subscribe: boolean) {
  const orders = ordersPage(page);
  await orders.button("EC2").click();
  await orders.button("RDS").click();
  const web = page.getByRole("article", { name: /EC2 web-1/ });
  const db = page.getByRole("article", { name: /RDS db-1/ });
  await page.locator(".request-source").dragTo(web);
  const topic = await orders.add("SNS トピック", "orders");
  for (const target of [db, topic]) {
    await web.getByRole("button", { name: "つなぐ", exact: true }).click();
    await target.getByRole("button", { name: "ここへつなぐ" }).click();
  }
  const audit = await orders.add("SQS キュー", "audit");
  const shipping = await orders.add("SQS キュー", "shipping");
  await orders.connect(topic, shipping, 1);
  if (subscribe) await orders.connect(topic, audit, 2);
  await orders.button("注文する").click();
  if (subscribe) {
    await page.getByRole("combobox", { name: "配送" }).selectOption({ index: 2 });
    assert.ok(await orders.button("監査の受信を停止中").isDisabled());
  }
}

comparisons.push({
  path: "challenges/orders/guide/audit/",
  open: async (page) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(new URL("/challenges/orders/guide/audit/?mode=browser", page.url()).href);
  },
  variants: [
    {
      design: "配送だけが購読",
      configure: (page) => configureAuditLesson(page, false),
      expected: "空",
    },
    {
      design: "監査も購読",
      configure: (page) => configureAuditLesson(page, true),
      expected: "A-001",
    },
  ],
  async runAndObserve(page) {
    const orders = ordersPage(page);
    await orders.button("トピックへ発行").click();
    await page.locator(".run-entry[data-outcome=accepted]").waitFor({ state: "attached" });
    assert.match(await orders.receive("shipping"), /A-001/);
    const resume = orders.button("監査の受信を再開");
    if (await resume.count()) await resume.click();
    const result = await orders.receive("audit");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
    if (result.includes("A-001")) return "A-001";
    assert.match(result, /メッセージは無かった/);
    return "空";
  },
});

for (const boundary of [false, true]) {
  const variant = (enabled: boolean): Variant => ({
    design: (boundary ? "期限" : "予約ID") + (enabled ? "を照合" : "を照合しない"),
    async configure(page) {
      await configureReservation(page, "version");
      await page.getByRole("button", { name: "追加要件に挑戦する →" }).click();
      await page
        .getByLabel("決済通知で購入を確定する条件")
        .selectOption(enabled ? "valid" : boundary ? "id" : "time");
    },
    expected: enabled ? (boundary ? "空き" : "B-16 予約中") : "A-0 購入確定",
  });
  comparisons.push({
    ...reservation,
    variants: [variant(false), variant(true)],
    async runAndObserve(page) {
      const click = async (name: string) => {
        await page.getByRole("button", { name, exact: true }).click();
        await page.locator("#challenge-controls[aria-busy=false]").waitFor();
      };

      await click("2人で残り1個に申し込む");
      if (boundary) await click("15秒 解放前にAの決済成功を通知");
      else {
        await click("15秒 Aの予約を解放");
        await click("16秒 Bが予約");
        await click("18秒 Aの決済成功を通知");
      }
      const result = await page.locator("#challenge-controls .sale-count").innerText();
      assert.match(result, boundary ? /15秒時点/ : /18秒時点/);
      if (result.includes("A-0 購入確定")) return "A-0 購入確定";
      assert.match(result, /pay-A-0 返金要確認/);
      if (result.includes("B-16 予約中")) return "B-16 予約中";
      assert.match(result, /空き/);
      return "空き";
    },
  });
}

for (const mode of ["noCheckout", "noNotification"] as const) {
  comparisons.push({
    ...reservation,
    variants: [
      {
        design:
          mode === "noCheckout" ? "申込者から決済サービスへの接続なし" : "決済通知への接続なし",
        configure: (page) => configureReservation(page, mode),
        expected: mode === "noCheckout" ? "決済未開始" : "通知先なし",
      },
      { ...guarded, design: "申込者から決済サービス、決済通知まで接続" },
    ],
    async runAndObserve(page) {
      await page.getByRole("button", { name: "基本実験をまとめて試す" }).click();
      await page.locator(".current-assessment[data-state=current]").waitFor();
      const result = await page.locator("#challenge-controls .sale-count").innerText();
      const log = await page.locator(".lab-log").innerText();
      if (result.includes("A-0 購入確定")) {
        assert.match(log, /pay-A-0 の成功通知/);
        assert.match(result, /確定 100/);
        return "A-0 購入確定";
      }
      assert.match(result, /A-0 予約中/);
      assert.match(result, /確定 99/);
      assert.doesNotMatch(log, /成功通知/);
      if (result.includes("決済は始まっていません")) {
        assert.doesNotMatch(log, /pay-A-0/);
        return "決済未開始";
      }
      assert.match(result, /pay-A-0 の通知先が未接続/);
      return "通知先なし";
    },
  });
}

import { openFestival, configureFestival, observeFestival } from "./festivalPage.ts";
comparisons.push({
  path: "challenges/festival/",
  open: openFestival,
  variants: [
    {
      design: "CloudFront と Lambda 関数 URL",
      configure: (p) => configureFestival(p, "A"),
      expected: "Lambda 2回 · 読み取り 2回 · S3 1回",
    },
    {
      design: "REST API と DynamoDB の直接統合",
      configure: (p) => configureFestival(p, "C"),
      expected: "Lambda 0回 · 読み取り 2回 · S3 1回",
    },
  ],
  runAndObserve: observeFestival,
});
