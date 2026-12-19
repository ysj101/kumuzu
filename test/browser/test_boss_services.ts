import assert from "node:assert/strict";
import { test } from "node:test";
import { inBrowser, useBrowserSession } from "./browser_harness.ts";

useBrowserSession();

test("設計は端末2台から始まり、パレットの5部品を公式アイコンで見分けられる", async () => {
  await inBrowser("boss-services", async ({ page, origin }) => {
    await page.goto(origin + "/challenges/world-boss/design/?mode=browser");
    const area = page.getByRole("region", { name: "構成" });
    await area.waitFor();
    assert.equal(await area.getByRole("article").count(), 2);
    const images = area.locator(".palette-item img");
    assert.equal(await images.count(), 5);
    for (const image of await images.all()) {
      await image.evaluate((element: HTMLImageElement) => element.decode());
      assert.equal(await image.getAttribute("draggable"), "false");
    }
    const sources = await images.evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("src")),
    );
    assert.equal(new Set(sources).size, 4);
  });
});
