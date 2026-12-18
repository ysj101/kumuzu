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
