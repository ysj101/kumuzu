import assert from "node:assert/strict";
import { test } from "node:test";
import { inBrowser, openInBrowserMode, useBrowserSession } from "./browser_harness.ts";

useBrowserSession();

test("狭い画面でデモと要件入力を使い、設計画面に進める", async () => {
  await inBrowser("workshop", async (scene) => {
    const { page } = scene;
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: /デモ再生/ }).click();
    await page.getByText("もう一度流す").waitFor();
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
