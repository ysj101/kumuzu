import { stopMoto } from "./stopMoto.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { confirmedSnapshotSchema } from "../../src/domain/worldBoss/bossState.ts";
import { playerIdSchema } from "../../src/domain/worldBoss/player.ts";
import {
  E1_NORMAL,
  E2_LAST_HIT,
  E3_CONFIRMED_WHILE_STOPPED,
  E3_WORKER_STOPPED,
  E4_AOI_DISPLAY_WHILE_HELD,
  E4_CONFIRMED,
  E4_DELAYED_DISPLAY,
  E5_SIMULTANEOUS_AND_RESEND,
} from "../world_boss_fixtures.ts";
import {
  inBrowser,
  openInBrowserMode,
  useBrowserSession,
  VERIFY_PAGE_TIMEOUT_MS,
  type BrowserScene,
} from "./browser_harness.ts";
import {
  expectedShownOutcome,
  fixedOutcomeOf,
  playersIn,
  worldBossPage,
  type ShownOutcome,
} from "./world_boss_page.ts";

useBrowserSession();

const CONFIRMATION_WAIT_MS = 10_000;
const POLL_MS = 500;

const openWorldBoss = async (scene: BrowserScene) => {
  await openInBrowserMode(scene);
  const view = worldBossPage(scene.page);
  await view.button(/世界ボス戦/).click();
  await view.button("構成を自分で試す").click();
  return view;
};

const assertShown = async (
  view: ReturnType<typeof worldBossPage>,
  expected: ShownOutcome,
): Promise<void> => {
  assert.deepEqual(await view.shownOutcome(playersIn(expected)), expected);
};

test("E1（同期・読直し）：アオイの攻撃が確定し、両端末の表示が期待と一致する", async () => {
  await inBrowser("E1", async (scene) => {
    const view = await openWorldBoss(scene);
    await view.button("参照の同期構成を読み込む").click();
    await view.startExperiment("E1");
    await view.press("aoi");
    for (const playerId of playerIdSchema.options) {
      await view.terminal(playerId).getByRole("button", { name: "表示を更新" }).click();
      await view.settle();
    }
    await assertShown(view, fixedOutcomeOf(E1_NORMAL, "referenceSync"));
  });
});

test("E2（同期）：先に押したアオイを保留すると、レンが勝ち、期待と一致する", async () => {
  await inBrowser("E2", async (scene) => {
    const view = await openWorldBoss(scene);
    await view.button("参照の同期構成を読み込む").click();
    await view.startExperiment("E2");
    await view.press("aoi");
    await scene.page.locator("[data-held-attack-id]").waitFor();
    await view.press("ren");
    await scene.page.locator("[data-held-attack-id]").getByRole("button", { name: "解放" }).click();
    await view.settle();
    await assertShown(view, fixedOutcomeOf(E2_LAST_HIT, "referenceSync"));
    assert.match(await view.historyText(), /実験装置で保留.*実験装置で解放/);
  });
});

test("E3（非同期）：止めているあいだは受付済みで確定しない。再開すると同じ攻撃が確定し、期待と一致する", async () => {
  await inBrowser("E3", async (scene) => {
    const view = await openWorldBoss(scene);
    await view.startExperiment("E3");
    await scene.page.locator("[data-worker-state=running]").waitFor();
    await view.button("集計ワーカーを停止").click();
    await scene.page.locator("[data-worker-state=stopped]").waitFor();
    await view.press("aoi");
    assert.equal(
      await view
        .terminal("aoi")
        .locator("[data-attack-id] [data-status]")
        .getAttribute("data-status"),
      "accepted",
    );
    const whileStopped = await view.shownOutcome([]);
    assert.deepEqual(
      { confirmedHp: whileStopped.confirmedHp, stateVersion: whileStopped.stateVersion },
      {
        confirmedHp: E3_CONFIRMED_WHILE_STOPPED.boss.confirmedHp,
        stateVersion: E3_CONFIRMED_WHILE_STOPPED.boss.stateVersion,
      },
    );
    await view.button("集計ワーカーを再開").click();
    const expected = fixedOutcomeOf(E3_WORKER_STOPPED, "referenceAsync");
    const deadline = Date.now() + CONFIRMATION_WAIT_MS;
    while (
      (await view.shownOutcome([])).stateVersion !== expected.stateVersion &&
      Date.now() < deadline
    ) {
      await scene.page.waitForTimeout(POLL_MS);
    }
    await assertShown(view, expected);
  });
});

test("E4（通知）：アオイへの通知を保留してレンが討伐すると、アオイだけ遅れ、解放で期待と一致する", async () => {
  await inBrowser("E4", async (scene) => {
    const view = await openWorldBoss(scene);
    await view.startExperiment("E4");
    await view.button("アオイへの通知を保留").click();
    await scene.page.locator("[data-notification-hold=aoi]").waitFor();
    await view.press("ren");
    await view.settle();
    await assertShown(
      view,
      expectedShownOutcome({
        confirmed: E4_CONFIRMED,
        terminalDisplays: [E4_AOI_DISPLAY_WHILE_HELD],
        attackOrders: {},
      }),
    );
    await scene.page.locator("[data-notification-hold=aoi]").getByRole("button").click();
    await view.settle();
    await assertShown(view, fixedOutcomeOf(E4_DELAYED_DISPLAY, "referenceNotified"));
  });
});

const procedurePageResultSchema = z.object({
  procedure: z.literal("completed"),
  confirmed: confirmedSnapshotSchema.shape.boss,
  resend: z.object({ status: z.literal("confirmed"), newlyConfirmed: z.literal(false) }).loose(),
});

test("E5：別 ID の同時解放と決定打の再送でも、勝者は 1 人で HP0、再送は何も確定しない", async () => {
  await inBrowser("E5", async ({ page, origin }) => {
    await page.goto(`${origin}/verify/browser-world-boss/`);
    await page.waitForSelector("body[data-result],body[data-error]", {
      timeout: VERIFY_PAGE_TIMEOUT_MS,
    });
    const result = procedurePageResultSchema.parse(
      JSON.parse((await page.locator("body").getAttribute("data-result")) ?? "null"),
    );
    const expectation = E5_SIMULTANEOUS_AND_RESEND.expectations[0];
    assert.ok(expectation?.kind === "oneOfOutcomes");
    assert.ok(
      expectation.outcomes.some(({ confirmed }) => {
        const { boss } = confirmed;
        return (
          boss.confirmedHp === result.confirmed.confirmedHp &&
          boss.stateVersion === result.confirmed.stateVersion &&
          boss.lastHit?.winnerPlayerId === result.confirmed.lastHit?.winnerPlayerId
        );
      }),
      JSON.stringify(result.confirmed),
    );
  });
});

test("E6：AWS を止めると攻撃は失敗して成功を作らず、起こし直して読直しへ流し直すと適用不能の手順が比較に出る", async () => {
  await inBrowser("E6-checks", async ({ page, origin }) => {
    await page.goto(`${origin}/verify/browser-outage/`);
    await page.waitForSelector("body[data-result],body[data-error]", {
      timeout: VERIFY_PAGE_TIMEOUT_MS,
    });
    assert.equal(await page.locator("body").getAttribute("data-result"), '{"unexpected":false}');
  });
  await inBrowser("E6-screen", async (scene) => {
    const view = await openWorldBoss(scene);
    const notice = scene.page.locator(".environment-notice");
    await view.startExperiment("E4");
    await view.button("アオイへの通知を保留").click();
    await view.press("ren");
    assert.equal(await scene.page.getByRole("button", { name: /AWS を止める/ }).count(), 0);
    await stopMoto(scene.page);
    await notice.getByRole("button", { name: "再試行" }).waitFor();
    await view.press("aoi");
    await scene.page.locator(".trouble[data-category=disconnected]").waitFor();
    assert.equal(
      await view
        .terminal("aoi")
        .locator("[data-attack-id] [data-status]")
        .getAttribute("data-status"),
      "failed",
    );
    assert.doesNotMatch(await view.historyText(), /アオイの攻撃1 命中確定/);

    await notice.getByRole("button", { name: "再試行" }).click();
    await notice.waitFor({ state: "detached" });
    await scene.page.locator("select[data-rerun-target]").selectOption("referenceSync");
    await scene.page.locator("button[data-rerun-source]").first().click();
    const comparison = scene.page.getByRole("region", { name: "二つの実行の比較" });
    await comparison.getByRole("rowheader", { name: "適用不能だった手順" }).waitFor();
    assert.match(await comparison.innerText(), /通知の保留（アオイ）/);
  });
});

test("初回は直結とSQS経由を比較し、同じ構成で2人を同時解放する", async () => {
  await inBrowser("first-battle", async (scene) => {
    const { page } = scene;
    await page.setViewportSize({ width: 375, height: 740 });
    await openInBrowserMode(scene);
    const { button } = worldBossPage(page);
    await button(/世界ボス戦/).click();
    const board = page.locator(".lesson-board");
    assert.doesNotMatch(await board.innerText(), /SQS/);
    await button("攻撃を1件送る").click();
    await button("受付の後にSQSを追加").waitFor();
    assert.match(await board.innerText(), /HP 0・勝者 アオイ/);
    await button("受付の後にSQSを追加").click();
    assert.doesNotMatch(await board.innerText(), /勝者 アオイ/);
    await button("集計を止めて同じ攻撃を送る").click();
    await button("集計を再開").waitFor();
    for (const value of ["送信成功", "停止中", "受付済み", "HP 1・勝者未確定"])
      assert.ok((await board.innerText()).includes(value));
    await board.getByText("SQS", { exact: true }).click();
    assert.match(await board.innerText(), /attack-aoi-1.*MessageId/);
    await button("集計を再開").click();
    await button("2人の攻撃を同時に送る").waitFor();
    assert.match(await board.innerText(), /HP 0・勝者 アオイ/);
    assert.equal(await board.getByText(/MessageId/).count(), 1);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    await button("2人の攻撃を同時に送る").click();
    await page.getByRole("heading", { name: "押した順・受付に届いた順・確定した順" }).waitFor();
    assert.match(await board.innerText(), /HP 0・勝者 (アオイ|レン)/);
    await button("構成を自分で試す").click();
    assert.equal(await page.locator("button[data-rerun-source]").count(), 3);
  });
});
