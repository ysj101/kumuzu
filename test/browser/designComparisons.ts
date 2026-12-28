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
  design: "受付で版を照合",
  configure: (page: Page) => configureReservation(page, "version"),
  expected: "A-0 購入確定",
};
async function purchase(page: Page, extra = false) {
  if (extra) await page.getByRole("button", { name: "追加要件に挑戦する →" }).click();
  const button = page.getByRole("button", { name: /実験をまとめて試す/ });
  await button.click();
  const area = page.locator(".sale-record");
  await area.locator('[data-state="current"]').waitFor();
  const saved = await area.locator(".sale-count").innerText();
  const log = await area.locator(".lab-log").innerText();
  if (saved.includes("B-16 購入確定")) {
    assert.match(log, /返金要確認/);
    assert.equal(await area.locator('[data-assessment-status="achieved"]').count(), 3);
    return "Bの購入を維持";
  }
  if (saved.includes("A-0 購入確定")) {
    if (extra) assert.match(log, /30秒後/);
    return "A-0 購入確定";
  }
  assert.match(log, /通知先に予約がありません/);
  return "未確定";
}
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
      return (
        (await page
          .locator(".lab-log")
          .getByText(/→ 予約成功/)
          .count()) + "件"
      );
    },
  },
  {
    ...reservation,
    variants: [
      guarded,
      {
        design: "決済時に予約ID・状態・期限を照合",
        configure: (page) => configureReservation(page, "safe"),
        expected: "Bの購入を維持",
      },
    ],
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
