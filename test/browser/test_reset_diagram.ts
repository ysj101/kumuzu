import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "playwright";
import { inBrowser, useBrowserSession } from "./browser_harness.ts";

useBrowserSession();

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

const reset = async (page: Page) => {
  const url = page.url();
  await button(page, "構成図をリセット").click();
  await page.getByRole("dialog").getByRole("button", { name: "リセットする" }).click();
  assert.equal(page.url(), url);
  assert.ok(await button(page, "構成図をリセット").isDisabled());
};

test("注文ガイドでキャンセルなら構成を保ち、リセットなら先頭からやり直せる", async () => {
  await inBrowser("reset-guide", async ({ page, origin }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(origin + "/challenges/orders/guide/?mode=browser");
    await button(page, "次へ →").click();
    await button(page, "SNS トピック").click();
    await page.locator(".request-source button").click();
    await button(page, "ここへつなぐ").click();
    await button(page, "SQS キュー").click();
    await page
      .getByRole("article", { name: /SNS トピック orders/ })
      .getByRole("button", { name: "つなぐ" })
      .click();
    await button(page, "ここへつなぐ").click();
    await button(page, "構成図をリセット").click();
    await button(page, "キャンセル").click();
    await page.getByText("2 要素 / 1 接続").waitFor();
    await reset(page);
    await page.getByRole("heading", { name: "注文の発信元を置こう" }).waitFor();
    await page.getByText("0 要素 / 0 接続").waitFor();
    assert.equal(await button(page, "受信して調べる").count(), 0);
    await button(page, "SNS トピック").click();
    await page.getByRole("heading", { name: "注文をSNSにつなごう" }).waitFor();
  });
});

test("注文DBのリセットで配置待ちのサブネットとVPCが消える", async () => {
  await inBrowser("reset-database", async ({ page, origin }) => {
    await page.goto(origin + "/challenges/private-database/?mode=browser");
    await button(page, "VPC").click();
    await button(page, "サブネット").click();
    await button(page, "ここに置く").waitFor();
    await reset(page);
    await page.getByText("まず VPC を置きましょう").waitFor();
    assert.equal(await button(page, "ここに置く").count(), 0);
  });
});

test("ボス戦のリセットでは最初の端末2台が残る", async () => {
  await inBrowser("reset-boss", async ({ page, origin }) => {
    await page.goto(origin + "/challenges/world-boss/design/?mode=browser");
    await button(page, "SQS キュー").click();
    await page.getByText("3 要素 / 0 接続").waitFor();
    await reset(page);
    await page.getByText("2 要素 / 0 接続").waitFor();
  });
});

test("予約販売では設計メモを残して受付方式を外す", async () => {
  await inBrowser("reset-reservation", async ({ page, origin }) => {
    await page.goto(origin + "/challenges/reservation/?mode=browser");
    await page.getByRole("textbox").fill("先着で受け付ける");
    await button(page, "設計を記録して試す").click();
    await button(page, "即時確保").click();
    await reset(page);
    assert.equal(await button(page, "即時確保").getAttribute("aria-pressed"), "false");
    assert.equal(await button(page, "申込を受付").count(), 0);
    await page.getByText("先着で受け付ける", { exact: true }).first().waitFor();
  });
});
