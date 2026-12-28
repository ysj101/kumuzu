import assert from "node:assert/strict";
import { test } from "node:test";
import type { Locator, Page } from "playwright";
import { inBrowser, openInBrowserMode, useBrowserSession } from "./browser_harness.ts";

useBrowserSession();

const center = async (element: Locator) => {
  const bounds = await element.boundingBox();
  assert.ok(bounds);
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
};

const addPair = async (page: Page) => {
  await page.getByRole("button", { name: /注文を配送担当/ }).click();
  const canvas = page.getByRole("region", { name: "構成" });
  await canvas.getByRole("button", { name: "SNS トピック" }).click();
  await canvas.getByRole("button", { name: "SQS キュー" }).click();
  const topic = canvas.getByRole("article", { name: /SNS/ });
  const queue = canvas.getByRole("article", { name: /SQS/ });
  await queue.getByText(/利用可能/).waitFor();
  return { canvas, topic, queue, start: topic.getByRole("button", { name: "つなぐ" }) };
};

test("注文カードの文字と枠から入力先にドラッグする", async () => {
  await inBrowser("drag-request", async (scene) => {
    const { page } = scene;
    await openInBrowserMode(scene);
    const { canvas, topic, queue } = await addPair(page);
    const source = canvas.locator(".request-source");
    const target = await center(topic);
    const origin = await center(source.locator("strong"));
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 10 });
    const preview = canvas.locator(".connection-preview");
    await preview.locator("rect").waitFor();
    assert.equal(await preview.evaluate((el) => getComputedStyle(el).overflow), "visible");
    const bounds = await source.boundingBox();
    assert.ok(bounds);
    const from = await center(preview.locator("circle"));
    assert.ok(Math.abs(from.y - (bounds.y + bounds.height)) < 1);
    await page.mouse.up();
    await canvas.locator(".request-link").waitFor();
    await source.getByRole("button", { name: /への接続を構成図から削除/ }).click();
    await source.dragTo(queue, { sourcePosition: { x: 1, y: 20 } });
    await canvas.locator(".request-link").waitFor();
    assert.equal(await canvas.locator(".connecting-hint").count(), 0);
  });
});

test("接続ドラッグの中止・移動・逆方向・重複とキーボード操作", async () => {
  await inBrowser("drag-orders", async (scene) => {
    const { page } = scene;
    await openInBrowserMode(scene);
    const { canvas, topic, queue, start } = await addPair(page);
    await start.click();
    await queue.getByRole("button", { name: "ここへつなぐ" }).waitFor();
    await page.keyboard.press("Escape");
    assert.ok(await start.isEnabled());
    assert.equal(await canvas.locator(".connecting-hint,.connection-label").count(), 0);
    const position = await topic.getAttribute("style");
    const target = await center(queue);
    await start.hover();
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 10 });
    await canvas.locator(".connection-preview rect").waitFor();
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await start.dragTo(topic.locator(".node-handle"));
    await start.dragTo(canvas.locator(".canvas"), { targetPosition: { x: 300, y: 15 } });
    assert.equal(
      await canvas.locator(".connection-preview,.connecting-hint,.connection-label").count(),
      0,
    );
    assert.equal(await topic.getAttribute("style"), position);
    const title = topic.locator(".node-handle");
    await title.hover();
    await page.mouse.down();
    await page.mouse.move(target.x, target.y);
    await page.mouse.up();
    assert.notEqual(await topic.getAttribute("style"), position);
    assert.equal(await canvas.locator(".connection-label").count(), 0);
    // 移動で重なるカードを戻す代わりに、新しいお題で向きと重複を確認する
    await page.getByRole("button", { name: "お題を選び直す" }).click();
    const next = await addPair(page);
    await next.queue.getByRole("button", { name: "つなぐ" }).dragTo(next.topic);
    await canvas
      .getByRole("alert")
      .getByText(/自動で転送/)
      .waitFor();
    await next.start.press("Enter");
    await next.queue.getByRole("button", { name: "ここへつなぐ" }).press("Enter");
    await canvas.getByText("2 要素 / 1 接続").waitFor();
    await next.start.dragTo(next.queue);
    await canvas
      .getByRole("alert")
      .getByText(/すでに接続/)
      .waitFor();
    assert.equal(await canvas.locator(".connection-label").count(), 1);
  });
});

test("「最後の一撃は誰のもの？」で端末から受付に線を引く", async () => {
  await inBrowser("drag-boss", async (scene) => {
    const { page } = scene;
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: /最後の一撃は誰のもの？/ }).click();
    await page.getByRole("button", { name: "対戦例を見る" }).click();
    await page.getByRole("button", { name: "構成を自分で試す" }).click();
    const parts = page.locator(".component-card");
    assert.equal(await parts.count(), 2);
    assert.equal(await page.locator(".operation-label").count(), 0);
    const add = page.getByRole("button", { name: "Lambda（受付）", exact: true });
    await add.click();
    assert.ok(await add.isDisabled());
    const source = page.getByRole("article", { name: "アオイの端末" });
    const target = page.getByRole("article", { name: "Lambda（受付）", exact: true });
    await source.getByRole("button", { name: "つなぐ" }).click();
    await target.getByRole("button", { name: "ここへつなぐ" }).press("Escape");
    assert.equal(await page.locator(".connecting-hint,.operation-label").count(), 0);
    await source.locator('.connect-edge[data-side="right"]').dragTo(target);
    await page.locator('[data-operation="sendAttack"]').first().waitFor();
    await page.getByRole("button", { name: "対戦例を見る" }).click();
    await page.getByRole("button", { name: "構成を自分で試す" }).click();
    assert.equal(await parts.count(), 3);
    assert.equal(await page.locator(".operation-label").count(), 1);
    await target.getByRole("button", { name: "Lambda（受付）を構成図から削除" }).click();
    assert.equal(await parts.count(), 2);
    assert.equal(await page.locator(".operation-label").count(), 0);
    assert.ok(await add.isEnabled());
  });
});

test("タッチで端まで引くと構成図がスクロールし、指を離したカードに接続する", async () => {
  await inBrowser("drag-touch", async (scene) => {
    const { page } = scene;
    await page.setViewportSize({ width: 375, height: 812 });
    await openInBrowserMode(scene);
    const { canvas, topic, queue } = await addPair(page);
    const start = topic.locator('.connect-edge[data-side="right"]');
    const client = await page.context().newCDPSession(page);
    await client.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    const touch = (
      type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
      point?: { x: number; y: number },
    ) => client.send("Input.dispatchTouchEvent", { type, touchPoints: point ? [point] : [] });
    const request = canvas.locator(".request-source strong");
    await request.scrollIntoViewIfNeeded();
    await touch("touchStart", await center(request));
    await touch("touchMove", await center(topic));
    await canvas.locator(".connection-preview rect").waitFor();
    await touch("touchEnd");
    await canvas.locator(".request-link").waitFor();
    await start.scrollIntoViewIfNeeded();
    const origin = await center(start);
    const edge = { x: 365, y: origin.y };
    await touch("touchStart", origin);
    await touch("touchMove", { x: origin.x + 50, y: origin.y });
    await canvas.locator(".connection-preview").waitFor();
    await touch("touchCancel");
    await canvas.locator(".connection-preview").waitFor({ state: "detached" });
    await touch("touchStart", origin);
    await touch("touchMove", edge);
    await page.waitForFunction(() => {
      const el = document.querySelector(".canvas-scroll");
      return el && el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
    });
    await touch("touchMove", await center(queue));
    await canvas.locator(".connection-preview rect").waitFor();
    await touch("touchEnd");
    await canvas.getByText("2 要素 / 1 接続").waitFor();
    assert.equal(await canvas.locator(".connecting-hint").count(), 0);
  });
});

test("上下左右の枠から接続でき、カードの位置は変わらない", async () => {
  await inBrowser("connect-edges", async (scene) => {
    const { page } = scene;
    await openInBrowserMode(scene);
    const { canvas, topic, queue } = await addPair(page);
    const position = await topic.getAttribute("style");
    for (const side of ["top", "right", "bottom", "left"]) {
      const edge = topic.locator(".connect-edge[data-side=" + side + "]");
      await edge.dragTo(queue);
      await canvas.getByText("2 要素 / 1 接続").waitFor();
      assert.equal(await topic.getAttribute("style"), position);
      await canvas.getByRole("button", { name: /への接続を構成図から削除/ }).click();
    }
    await topic.locator(".connect-edge").first().dragTo(topic);
    assert.equal(
      await canvas.locator(".connection-preview,.connecting-hint,.connection-label").count(),
      0,
    );
  });
});
