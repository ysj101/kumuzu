import assert from "node:assert/strict";
import { test } from "node:test";
import type { Locator } from "playwright";
import { inBrowser, openInBrowserMode, useBrowserSession } from "./browser_harness.ts";

useBrowserSession();

const bounds = async (locator: Locator) => {
  const box = await locator.boundingBox();
  assert.ok(box);
  return box;
};

test("パレットからの配置は中断や図外で追加せず、プレビューの位置に1個だけ置いて接続できる", async () => {
  await inBrowser("place-order", async (scene) => {
    const { page } = scene;
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: /注文を配送担当/ }).click();
    const area = page.getByRole("region", { name: "構成" });
    const palette = area.getByRole("button", { name: "SNS トピック" });
    const canvas = await bounds(area.locator(".canvas"));
    const preview = page.locator('.placement-preview[data-valid="true"]');
    const drag = async () => {
      await palette.hover();
      await page.mouse.down();
      await page.mouse.move(canvas.x + 230, canvas.y + 210, { steps: 5 });
      await preview.waitFor();
    };
    await palette.dragTo(area.getByRole("heading", { name: "構成図" }));
    await drag();
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await preview.waitFor({ state: "detached" });
    assert.equal(await area.getByRole("article").count(), 0);
    await drag();
    await page.waitForFunction(() => {
      const box = document.querySelector(".placement-preview")?.getBoundingClientRect();
      const canvas = document.querySelector(".canvas")?.getBoundingClientRect();
      return box && canvas && Math.abs(box.left + box.width / 2 - canvas.left - 230) < 1;
    });
    const planned = await bounds(preview);
    await page.mouse.up();
    const topic = area.getByRole("article", { name: /SNS/ });
    await topic.getByText(/利用可能/).waitFor();
    const placed = await bounds(topic);
    assert.equal(placed.x, planned.x);
    assert.equal(placed.y, planned.y);
    assert.ok(Math.abs(placed.x + placed.width / 2 - canvas.x - 230) < 1);
    assert.equal(await area.getByRole("article").count(), 1);
    await area.getByRole("button", { name: "SQS キュー" }).press("Enter");
    const queue = area.getByRole("article", { name: /SQS/ });
    await topic.locator('.connect-edge[data-side="right"]').dragTo(queue);
    await area.getByText("2 要素 / 1 接続").waitFor();
    await area.getByText("購読中").first().waitFor();
    await queue.getByRole("button", { name: "queue-1を構成図から削除" }).click();
    await area.getByText("1 要素 / 0 接続").waitFor();
    assert.equal(await queue.count(), 0);
  });
});

test("「最後の一撃は誰のもの？」でもスクロールした構成図にDynamoDBを配置できる", async () => {
  await inBrowser("place-boss", async (scene) => {
    const { page } = scene;
    // 構成図が縦に収まりきらない高さで、スクロール後の配置座標を検証する。
    await page.setViewportSize({ width: 1600, height: 660 });
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: /最後の一撃は誰のもの？/ }).click();
    await page.getByRole("button", { name: "対戦例を見る" }).click();
    await page.getByRole("button", { name: "構成を自分で試す" }).click();
    const area = page.getByRole("region", { name: "構成" });
    const viewport = area.locator(".canvas-scroll");
    await viewport.evaluate((el) => {
      el.scrollTop = 150;
    });
    assert.ok(await viewport.evaluate((el) => el.scrollTop > 0));
    const box = await bounds(viewport);
    await area
      .getByRole("button", { name: "DynamoDB テーブル" })
      .dragTo(viewport, { targetPosition: { x: 610, y: 270 } });
    const card = area.getByRole("article", { name: "DynamoDB テーブル boss-table-1", exact: true });
    await card.waitFor();
    const icon = area.getByRole("button", { name: "DynamoDB テーブル" }).locator("img");
    const glyph = card.locator("img");
    await glyph.evaluate((img: HTMLImageElement) => img.decode());
    assert.equal(await glyph.getAttribute("src"), await icon.getAttribute("src"));
    assert.equal(await glyph.getAttribute("draggable"), "false");
    const placed = await bounds(card);
    assert.ok(Math.abs(placed.x + placed.width / 2 - box.x - 610) < 1);
    assert.ok(Math.abs(placed.y + 95 - box.y - 270) < 1);
    assert.equal(await area.getByRole("article", { name: /DynamoDB/ }).count(), 1);
    await area
      .getByRole("article", { name: "レンの端末" })
      .locator('.connect-edge[data-side="right"]')
      .dragTo(card);
    await area.locator('[data-operation="readConfirmedState"]').waitFor();
    await card.getByRole("button", { name: "boss-table-1を構成図から削除" }).press("Enter");
    await card.waitFor({ state: "detached" });
  });
});

test("タッチで配置をキャンセルしてから同じサービスを配置できる", async () => {
  await inBrowser("place-touch", async (scene) => {
    const { page } = scene;
    await page.setViewportSize({ width: 375, height: 812 });
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: /注文を配送担当/ }).click();
    const area = page.getByRole("region", { name: "構成" });
    await area.evaluate((el) => el.scrollIntoView());
    const item = await bounds(area.getByRole("button", { name: "SQS キュー" }));
    const canvas = await bounds(area.locator(".canvas"));
    const client = await page.context().newCDPSession(page);
    await client.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    for (const type of ["touchCancel", "touchEnd"] as const) {
      await client.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: item.x + 30, y: item.y + 20 }],
      });
      await client.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: canvas.x + 180, y: canvas.y + 145 }],
      });
      const preview = page.locator('.placement-preview[data-valid="true"]');
      await preview.waitFor();
      await client.send("Input.dispatchTouchEvent", { type, touchPoints: [] });
      await preview.waitFor({ state: "detached" });
      assert.equal(await area.getByRole("article").count(), type === "touchCancel" ? 0 : 1);
    }
  });
});
