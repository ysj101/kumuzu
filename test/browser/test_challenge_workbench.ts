import assert from "node:assert/strict";
import { test } from "node:test";
import { challengePaths } from "../../src/web/challengePaths.ts";
import { inBrowser, openInBrowserMode, useBrowserSession } from "./browser_harness.ts";

useBrowserSession();

test("全課題で実行欄の先頭に判定を一つ置き、狭い画面で操作と往復できる", async () => {
  await inBrowser("workbench", async ({ page, origin }) => {
    for (const path of challengePaths.filter(
      (p) => p !== "challenges/" && p !== "challenges/custom/",
    )) {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(origin + "/" + path + "?mode=browser");
      const panel = page.locator("[data-execution] > .current-assessment");
      await panel.waitFor({ timeout: 10000 });
      assert.equal(await page.locator(".assessment").count(), 1, path);
      assert.equal(await panel.locator("[aria-live]").count(), 1, path);
      assert.ok(
        await panel.evaluate(
          (el) => !!el.parentElement?.querySelector(".current-assessment ~ #challenge-controls"),
        ),
        path,
      );
      const design = page.locator("#challenge-design");
      if (await design.count()) {
        const left = await design.boundingBox();
        const right = await panel.boundingBox();
        assert.ok(left && right && right.x >= left.x + left.width - 1, path);
      }
      await page.setViewportSize({ width: 375, height: 812 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375, path);
      await page.getByRole("button", { name: "達成状況へ", exact: true }).first().press("Enter");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "current-progress", path);
      await page.getByRole("button", { name: "操作へ", exact: true }).press("Enter");
      assert.match(
        await page.evaluate(() => document.activeElement?.id ?? ""),
        /^(challenge-controls|challenge-design|sale-design|guide-next)$/,
        path,
      );
    }
    const pasted = "  任意の要件\n\n次の段落  ";
    await page.evaluate(
      (t) => window.history.pushState(t, "", "/challenges/custom/?mode=browser"),
      pasted,
    );
    await page.reload();
    assert.equal(await page.locator(".requirement-goal").textContent(), pasted);
    await page.locator("[data-workbench=manual] #challenge-controls").waitFor();
    assert.equal(await page.locator(".assessment,.celebration").count(), 0);
  });
});

test("記録を取得できないときに操作を重ねず、入力を残して再試行する", async () => {
  await inBrowser("execution-retry", async (scene) => {
    const { page } = scene;
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: /限定100個/ }).click();
    const { configureReservation } = await import("./reservationPage.ts");
    await configureReservation(page, "version");
    const memo = page.getByRole("textbox", { name: "設計メモ" });
    await page.getByText("設計メモ（任意）").click();
    await memo.fill("照合あり");
    // 最初の依頼だけを保留して失敗させる。再試行には本来の実行部を使う。
    await page.evaluate(async () => {
      const url = "/src/web/reservation/execution.ts";
      const { execution }: typeof import("../../src/web/reservation/execution.ts") = await import(
        url
      );
      const original = execution.request;
      let count = 0;
      execution.request = () => {
        document.body.dataset.requests = String(++count);
        return new Promise((_, reject) => {
          window.addEventListener(
            "reject-request",
            () => {
              execution.request = original;
              reject(new Error("offline"));
            },
            { once: true },
          );
        });
      };
    });
    const action = page.getByRole("button", { name: "2人で残り1個に申し込む" });
    await action.evaluate((el) => {
      if (!(el instanceof HTMLButtonElement)) throw Error("申込ボタンがありません");
      el.click();
      el.click();
    });
    await page.locator("#challenge-controls[aria-busy=true]").waitFor();
    assert.equal(await action.isDisabled(), true);
    assert.equal(await page.locator("body").getAttribute("data-requests"), "1");
    const target = page.getByText("設計メモ（任意）");
    await target.focus();
    await page.evaluate(() => window.dispatchEvent(new Event("reject-request")));
    await page.locator("#challenge-controls [role=alert]").waitFor();
    assert.equal(await target.evaluate((el) => el === document.activeElement), true);
    assert.equal(await memo.inputValue(), "照合あり");
    assert.equal(await page.locator(".sale-count").count(), 0);
    await page.getByRole("button", { name: /再試行.*2人/ }).click();
    await page
      .locator(".sale-count")
      .getByText(/A-0 予約中/)
      .waitFor();
    assert.equal(await memo.inputValue(), "照合あり");
  });
});
