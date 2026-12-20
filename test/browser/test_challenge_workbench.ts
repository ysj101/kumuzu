import assert from "node:assert/strict";
import { test } from "node:test";
import { challengePaths } from "../../src/web/challengePaths.ts";
import { inBrowser, useBrowserSession } from "./browser_harness.ts";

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
