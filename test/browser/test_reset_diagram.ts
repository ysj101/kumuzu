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
    await page.goto(origin + "/challenges/orders/guide/audit/?mode=browser");

    await button(page, "SNS トピック").click();

    await button(page, "SQS キュー").click();
    await page
      .getByRole("article", { name: /SNS トピック/ })
      .getByRole("button", { name: "つなぐ" })
      .click();
    await button(page, "ここへつなぐ").click();
    await button(page, "構成図をリセット").click();
    await button(page, "キャンセル").click();
    await page.getByText("2 要素 / 1 接続").waitFor();
    await reset(page);
    await page.getByRole("heading", { name: "監査担当にも届けよう" }).waitFor();
    await page.getByText("0 要素 / 0 接続").waitFor();
    assert.equal(await button(page, "受信して調べる").count(), 0);
    await button(page, "SNS トピック").click();
    await page.getByRole("article", { name: /SNS トピック/ }).waitFor();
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

test("予約販売では設計メモを残してAWS構成を消す", async () => {
  await inBrowser("reset-reservation", async ({ page, origin }) => {
    await page.goto(origin + "/challenges/reservation/?mode=browser");
    const memo = page.getByRole("textbox", { name: "設計メモ" });
    await page.getByText("設計メモ（任意）").click();
    await memo.fill("先着で受け付ける");
    await button(page, "Lambda（予約受付）").click();
    await reset(page);
    assert.ok(await button(page, "Lambda（予約受付）").isVisible());
    assert.ok(await button(page, "2人で残り1個に申し込む").isDisabled());
    assert.ok(await memo.isVisible());
    assert.equal(await memo.inputValue(), "先着で受け付ける");
  });
});
