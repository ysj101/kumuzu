import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "playwright";
import { inBrowser, openInBrowserMode, useBrowserSession } from "./browser_harness.ts";

useBrowserSession();

const RESTART_TIMEOUT_MS = 180_000;
const FIRST_START_LINES = 5;
const withoutDistribution = (text: string): string => text.replace(/（配布物.*$/, "");

const terminalTexts = (page: Page): Promise<string[]> =>
  page
    .getByRole("log", { name: "ブラウザ内の AWS の出来事" })
    .locator(".terminal-text")
    .allInnerTexts();

test("ターミナルを開くと Moto の起動の段階が順に並び、止めると停止、再試行で起動し直しの行が続く", async () => {
  await inBrowser("terminal", async (scene) => {
    const { page } = scene;
    await openInBrowserMode(scene);
    await page.getByRole("button", { name: "ターミナルを開く" }).click();
    const terminal = page.getByRole("region", { name: /ターミナル/ });

    assert.deepEqual((await terminalTexts(page)).map(withoutDistribution), [
      "起動を始めています",
      "Python（Pyodide）を起動中",
      "Moto と依存を導入中",
      "Moto を初期化中",
      "準備できました",
    ]);
    assert.match(
      (await terminalTexts(page)).at(-1) ?? "",
      /配布物 \S+：キャッシュから \d+ 件・取得 \d+ 件・取り直し \d+ 件/,
    );

    await page.getByRole("button", { name: /注文を配送担当に知らせる/ }).click();
    await page.getByRole("button", { name: "ブラウザ内の AWS を止める（障害の再現）" }).click();
    await page.getByRole("alert").getByRole("button", { name: "再試行" }).click();
    await terminal.getByText("準備できました").nth(1).waitFor({ timeout: RESTART_TIMEOUT_MS });

    assert.deepEqual(
      (await terminalTexts(page)).slice(FIRST_START_LINES).map(withoutDistribution),
      [
        "ブラウザ内の AWS を止めました",
        "再試行：古い Worker を捨て、新しい Worker で起動し直します",
        "起動を始めています",
        "Python（Pyodide）を起動中",
        "Moto と依存を導入中",
        "Moto を初期化中",
        "準備できました",
      ],
    );

    await terminal.getByRole("button", { name: "閉じる" }).click();
    await page.getByRole("button", { name: "ターミナルを開く" }).waitFor();
  });
});
