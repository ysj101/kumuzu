import { stopWasm } from "./stopWasm.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Locator, Page } from "playwright";
import {
  inBrowser,
  openInBrowserMode,
  useBrowserSession,
  type BrowserScene,
} from "./browser_harness.ts";
import { worldBossPage } from "./world_boss_page.ts";

useBrowserSession();

const RESTART_TIMEOUT_MS = 180_000;
const APPLY_TIMEOUT_MS = 60_000;
const POLLING_OBSERVED_MS = 2_000;
const MIN_MERGED_RECEIVES = 3;
const engine = "AWS Emulator WASM";
const FIRST_START_LINES = 4;
const withoutDistribution = (text: string): string => text.replace(/（配布物.*$/, "");

const terminalTexts = (page: Page): Promise<string[]> =>
  page
    .getByRole("log", { name: "ブラウザ内の AWS の出来事" })
    .locator(".terminal-text")
    .allInnerTexts();

test("ターミナルを開くと Wasm の起動の段階が順に並び、止めると停止、再試行で起動し直しの行が続く", async () => {
  await inBrowser("terminal", async (scene) => {
    const { page } = scene;
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: "ターミナルを開く" }).click();
    const terminal = page.getByRole("region", { name: /ターミナル/ });

    assert.deepEqual((await terminalTexts(page)).map(withoutDistribution), [
      "起動を始めています",
      "AWS Emulator の WASM を取得・検証中",
      "AWS Emulator を初期化中",
      "準備できました",
    ]);
    assert.match(
      (await terminalTexts(page)).at(-1) ?? "",
      /配布物 \S+：キャッシュから \d+ 件・取得 \d+ 件・取り直し \d+ 件/,
    );

    await page.getByRole("button", { name: /注文を配送担当に知らせる/ }).click();
    assert.equal(await page.getByRole("button", { name: /AWS を止める/ }).count(), 0);
    assert.equal(await page.locator(".topbar").getByText(`ブラウザ内（${engine}）`).count(), 0);
    await terminal.getByRole("heading", { name: `ターミナル：ブラウザ内（${engine}）` }).waitFor();
    await stopWasm(page);
    await page.getByRole("alert").getByRole("button", { name: "再試行" }).click();
    await terminal.getByText("準備できました").nth(1).waitFor({ timeout: RESTART_TIMEOUT_MS });

    assert.deepEqual(
      (await terminalTexts(page)).slice(FIRST_START_LINES).map(withoutDistribution),
      [
        "ブラウザ内の AWS を止めました",
        "再試行：古い Worker を捨て、新しい Worker で起動し直します",
        "起動を始めています",
        "AWS Emulator の WASM を取得・検証中",
        "AWS Emulator を初期化中",
        "準備できました",
      ],
    );

    await terminal.getByRole("button", { name: "閉じる" }).click();
    await page.getByRole("button", { name: "ターミナルを開く" }).waitFor();
  });
});

const openTerminal = async (scene: BrowserScene): Promise<Locator> => {
  await openInBrowserMode(scene);
  await scene.page.getByRole("button", { name: "ターミナルを開く" }).click();
  return scene.page.getByRole("region", { name: /ターミナル/ });
};

const placeService = async (page: Page, kind: string, name: string): Promise<Locator> => {
  await page.getByRole("button", { name: kind, exact: true }).click();
  const field = page
    .getByRole("article", { name: new RegExp(`^${kind}`) })
    .last()
    .getByLabel("名前");
  await field.fill(name);
  await field.press("Enter");
  const placed = page.getByRole("article", { name: `${kind} ${name}` });
  await placed.getByText(/利用可能/).waitFor({ timeout: APPLY_TIMEOUT_MS });
  return placed;
};

test("注文配送の構成を描いて流すと、作成・購読・発行・受信の呼び出しが結果つきで並ぶ", async () => {
  await inBrowser("terminal-orders", async (scene) => {
    const { page } = scene;
    const terminal = await openTerminal(scene);
    // エミュレーター上の名前は kumuzu-<図の名前>-<ハッシュ>
    await page.getByRole("button", { name: /注文を配送担当に知らせる/ }).click();
    const topic = await placeService(page, "SNS トピック", "orders");
    const queue = await placeService(page, "SQS キュー", "shipping");
    await topic.getByRole("button", { name: "つなぐ" }).click();
    await queue.getByRole("button", { name: "ここへつなぐ" }).click();
    await page.getByText("購読中", { exact: true }).waitFor({ timeout: APPLY_TIMEOUT_MS });
    await page.locator(".request-source button").click();
    await page
      .getByRole("article", { name: "SNS トピック orders" })
      .getByRole("button", { name: "ここへつなぐ" })
      .click();
    await page
      .getByLabel("流すデータ")
      .fill(JSON.stringify({ orderId: "order-terminal-1", memo: "hidden-note" }));
    await page.getByRole("button", { name: "トピックへ発行", exact: true }).click();
    await terminal.getByText(/^Publish kumuzu-orders-\S+ → 200/).waitFor();
    const result = page.getByRole("region", { name: "結果を調べる" });
    await result.getByRole("button", { name: "受信して調べる" }).first().click();
    await terminal.getByText(/^ReceiveMessage kumuzu-shipping-\S+ → 200 1 件/).waitFor();

    const texts = await terminalTexts(page);
    assert.doesNotMatch(texts.join(" "), /hidden-note/);
    assert.match(
      texts.join(" "),
      /SNS kumuzu-orders-\S+ → SQS kumuzu-shipping-\S+ · 1件を受信して削除/,
    );
    const expectedLines = [
      /HTTP POST \/api\/runs\/input → 完了（200）/,
      /HTTP POST \/api\/runs\/receive → 完了（200）/,
      /メッセージの送信 → 完了（Publish orders \{"orderId":"order-terminal-1"\}）/,
      /メッセージの受信 → 完了（ReceiveMessage shipping 1件 \{"orderId":"order-terminal-1"\}）/,
      /^CreateTopic kumuzu-orders-\S+ → 200 \d+ms/,
      /^CreateQueue kumuzu-shipping-\S+ → 200 \d+ms/,
      /^Subscribe kumuzu-orders-\S+ → kumuzu-shipping-\S+ → 200 \d+ms/,
      /^Publish kumuzu-orders-\S+ → 200 \d+ms/,
      /^ReceiveMessage kumuzu-shipping-\S+ → 200 1 件 \d+ms/,
    ];
    expectedLines.forEach((line) =>
      assert.ok(
        texts.some((text) => line.test(text)),
        `${line} が出ていません: ${texts.join(" / ")}`,
      ),
    );
  });
});

test("集計ワーカーが空のキューを待つあいだ、受信の繰り返しは 1 行にまとまり、届いたら件数の違う行が出る", async () => {
  await inBrowser("terminal-polling", async (scene) => {
    const { page } = scene;
    const terminal = await openTerminal(scene);
    const view = worldBossPage(page);
    await view.button(/最後の一撃は誰のもの？/).click();
    await view.button("対戦例を見る").click();
    await view.button("構成を自分で試す").click();
    await view.startExperiment("E3");
    await page.locator("[data-worker-state=running]").waitFor();
    await page.waitForTimeout(POLLING_OBSERVED_MS);

    const idle = (await terminalTexts(page)).filter((text) => / → 200 0 件 /.test(text));
    const counts = idle.map((text) => Number(/×(\d+)$/.exec(text)?.[1] ?? "1"));
    assert.ok(
      Math.max(...counts) >= MIN_MERGED_RECEIVES,
      `まとまった受信の行がありません: ${idle.join(" / ")}`,
    );

    await view.press("aoi");
    await terminal.getByText(/^ReceiveMessage \S+ → 200 1 件/).waitFor();
    await terminal.getByText(/攻撃受付 → SQS に登録/).waitFor();
  });
});

test("ターミナルの開閉でページ全体がスクロールせず、設計画面の下端まで使える", async () => {
  await inBrowser("terminal-fit", async (scene) => {
    const { page } = scene;
    await page.setViewportSize({ width: 1280, height: 720 });
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: /注文を配送担当/ }).click();
    const open = page.getByRole("button", { name: "ターミナルを開く" });
    const panel = page.getByRole("region", { name: /ターミナル/ });
    const checkPage = async () => {
      const size = await page.evaluate(() => [
        document.documentElement.scrollHeight - innerHeight,
        document.documentElement.scrollWidth - innerWidth,
      ]);
      assert.deepEqual(size, [0, 0]);
    };
    await open.click();
    await checkPage();
    for (const selector of [".app-content", ".workbench-columns"]) {
      assert.equal(
        await page.locator(selector).evaluate((el) => el.scrollHeight - el.clientHeight),
        0,
      );
    }
    const top = await panel.evaluate((el) => el.getBoundingClientRect().top);
    for (const selector of [".requirement", ".design-area", ".run-area"]) {
      assert.ok(
        (await page.locator(selector).evaluate((el) => el.getBoundingClientRect().bottom)) <= top,
      );
    }
    await panel.getByRole("button", { name: "閉じる" }).click();
    await checkPage();
    assert.equal(
      await page.locator(".design-area").evaluate((el) => el.getBoundingClientRect().bottom),
      720,
    );
    await page.setViewportSize({ width: 375, height: 667 });
    await open.click();
    await checkPage();
    await page.getByRole("region", { name: "結果を調べる" }).scrollIntoViewIfNeeded();
    await checkPage();
  });
});
