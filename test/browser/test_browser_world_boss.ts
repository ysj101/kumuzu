import { checkCelebration, noCelebration } from "./celebration.ts";
import { stopWasm } from "./stopWasm.ts";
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
  await view.button(/最後の一撃は誰のもの？/).click();
  await view.button("対戦例を見る").click();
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
    await scene.page.getByText("構成例を読み込む", { exact: true }).click();
    await view.button("参照の同期構成を読み込む").click();
    await view.startExperiment("E1");
    await scene.page.locator('.run-area .guide [data-state="next"]').waitFor();
    assert.match(
      await scene.page.locator(".current-assessment").innerText(),
      /アオイの端末で「攻撃する」/,
    );
    await view.press("aoi");
    for (const playerId of playerIdSchema.options) {
      await view.terminal(playerId).getByRole("button", { name: "表示を更新" }).click();
      await view.settle();
    }
    await assertShown(view, fixedOutcomeOf(E1_NORMAL, "referenceSync"));
    const { page } = scene;
    const status = page.locator(".run-area .experiment-result li[data-assessment-status=achieved]");
    await status.waitFor();
    await checkCelebration(page, "実験成功！");
    assert.match(await page.locator(".progress-summary").innerText(), /2 \/ 3 達成/);
    assert.match(await page.locator(".boss-result").innerText(), /HP 2・勝者 未確定/);
    assert.equal(await page.locator("[data-confirmed-hp]").isVisible(), false);
    await page.getByText("端末と比較", { exact: true }).click();
    assert.ok(await page.locator("[data-confirmed-hp]").isVisible());
    assert.equal(await page.locator(".assessment").count(), 1);
    assert.equal(await status.locator("p").first().isVisible(), false);
    await status.locator("summary").click();
    assert.match(await status.innerText(), /初期HP 3/);
    await noCelebration(page);
    await page.getByRole("button", { name: "SQS キュー", exact: true }).click();
    await page.locator(".current-assessment[data-state=stale]").getByText("変更前の結果").waitFor();
    assert.doesNotMatch(await page.locator(".progress-summary").innerText(), /実験成功/);
  });
});

test("E2（同期）：先に押したアオイを保留すると、レンが勝ち、期待と一致する", async () => {
  await inBrowser("E2", async (scene) => {
    const view = await openWorldBoss(scene);
    await view.button("同期構成で実験を始める").waitFor();
    await view.startExperiment("E2");
    await scene.page
      .locator(".run-area .experiment-result [data-assessment-status=achieved]")
      .waitFor();
    await scene.page.locator(".run-area [data-winner=ren]").waitFor({ state: "attached" });
    assert.equal(await scene.page.locator(".run-area [data-held-attack-id]").count(), 0);
    await assertShown(view, fixedOutcomeOf(E2_LAST_HIT, "referenceSync"));
    assert.equal(await scene.page.locator("#tally-worker-heading").count(), 0);
    assert.match(await view.historyText(), /実験装置で保留.*実験装置で解放/);
  });
});

test("E2（非同期）：SQSを経由してもレンの確定後にアオイを解放する", async () => {
  await inBrowser("E2-async", async (scene) => {
    const view = await openWorldBoss(scene);
    const { page } = scene;
    await page.getByText("構成例を読み込む", { exact: true }).click();
    await view.button("参照の非同期構成を読み込む").click();
    await view.startExperiment("E2");
    await page.locator(".boss-starter [data-execution-mode=async]").waitFor();
    await page.locator(".run-area .experiment-result [data-assessment-status=achieved]").waitFor();
    const goals = page.locator(".current-assessment");
    assert.match(await goals.innerText(), /アオイとレンの端末で「表示を更新」/);
    for (const player of playerIdSchema.options) {
      await view.terminal(player).getByRole("button", { name: "表示を更新" }).click();
      await view.settle();
    }
    await goals.getByText(/追加の操作は不要/).waitFor();
    for (const [point, players] of [
      ["pressed", ["aoi", "ren"]],
      ["confirmed", ["ren", "aoi"]],
    ] as const) {
      const entries = page.locator(`[data-order-point=${point}] li`);
      assert.deepEqual(
        await entries.evaluateAll((items) => items.map((item) => item.dataset.playerId)),
        players,
      );
    }
  });
});

test("非同期・通知の8接続で実験成功とゲームの3要件を確認し、追加攻撃後は再実験を案内する", async () => {
  await inBrowser("boss-goals", async (scene) => {
    const view = await openWorldBoss(scene);
    const { page } = scene;
    await page.getByText("構成例を読み込む", { exact: true }).click();
    await view.button("参照の非同期構成を読み込む").click();
    const connect = async (from: string, to: string) => {
      const card = (name: string) => page.getByRole("article", { name, exact: true });
      await card(from).getByRole("button", { name: "つなぐ" }).press("Enter");
      await card(to).getByRole("button", { name: "ここへつなぐ" }).press("Enter");
    };
    await connect("Lambda（集計）", "AppSync Events");
    await connect("AppSync Events", "アオイの端末");
    await connect("AppSync Events", "レンの端末");
    await page
      .locator(".boss-starter [data-execution-mode=async][data-display-method=notification]")
      .waitFor();
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.evaluate(() => {
      document.addEventListener("animationstart", (event) => {
        if (event.animationName === "celebrate-pop")
          document.body.dataset.celebrations = String(
            Number(document.body.dataset.celebrations ?? 0) + 1,
          );
      });
    });
    await view.startExperiment("E2");
    await page.getByRole("heading", { name: "実験成功", exact: true }).waitFor();
    const goals = page.locator(".current-assessment");
    assert.equal(
      await goals.locator(':scope > ul > li[data-assessment-status="achieved"]').count(),
      3,
    );
    assert.match(await goals.innerText(), /配線の変更や追加の操作は不要/);
    assert.match(await goals.innerText(), /最後の一撃はレン/);
    assert.match(await view.terminal("ren").innerText(), /最後の一撃/);
    assert.match(await view.terminal("aoi").innerText(), /討伐後のため不成立/);
    await page.locator('body[data-celebrations="1"]').waitFor({ timeout: 5000 });
    await checkCelebration(page, "実験成功！");
    await view.readDatabase();
    await noCelebration(page);
    await view.startExperiment("E2");
    await page.locator('body[data-celebrations="2"]').waitFor({ timeout: 5000 });
    await checkCelebration(page, "実験成功！");
    await view.press("aoi");
    await goals.getByText(/順番か回数/).waitFor();
    assert.doesNotMatch(await goals.innerText(), /追加の操作は不要/);
    assert.match(await goals.innerText(), /最初からやり直し/);
    await view.button("実行を終了").click();
    await goals.getByText(/この実行は終了/).waitFor();
  });
});

test("E3（非同期）：止めているあいだは受付済みで確定しない。再開すると同じ攻撃が確定し、期待と一致する", async () => {
  await inBrowser("E3", async (scene) => {
    const view = await openWorldBoss(scene);
    await view.startExperiment("E3");
    const controls = scene.page.getByRole("region", { name: "集計の停止・再開" });
    await controls.locator("[data-worker-state=running]").waitFor();
    assert.match(await controls.innerText(), /Lambda（集計）だけを止めて.*受付.*SQS キュー/);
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
    await stopWasm(scene.page);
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
    await scene.page.getByText("実行履歴・比較").click();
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
    await button(/最後の一撃は誰のもの？/).click();
    await button("対戦例を見る").click();
    const board = page.locator(".lesson-board");
    assert.doesNotMatch(await board.innerText(), /SQS/);
    await button("攻撃を1件送る").click();
    await board
      .getByText(/HP 0・勝者 アオイ/)
      .first()
      .waitFor();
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
    await button("発展課題を開く").waitFor();
    await checkCelebration(page, "基本要件クリア！");
    assert.match(await page.locator(".lesson-compare").innerText(), /DynamoDB.*SQS/s);
    const raceStatus = page.getByText("同時攻撃の勝者");
    assert.equal(await raceStatus.count(), 0);
    assert.equal(await button("2人の攻撃を同時に送る").count(), 0);
    await button("発展課題を開く").click();
    await button("2人の攻撃を同時に送る").waitFor();
    assert.match(
      await page.locator(".assessment li").filter({ has: raceStatus }).innerText(),
      /未確認/,
    );
    assert.match(await board.innerText(), /HP 0・勝者 アオイ/);
    assert.equal(await board.getByText(/MessageId/).count(), 1);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    await button("2人の攻撃を同時に送る").click();
    await page.getByRole("heading", { name: "押した順・受付に届いた順・確定した順" }).waitFor();
    assert.match(await board.innerText(), /HP 0・勝者 (アオイ|レン)/);
    await checkCelebration(page, "発展課題クリア！");
    await button("基本要件に戻る").click();
    await noCelebration(page);
    assert.equal(await raceStatus.count(), 0);
    assert.equal(await button("2人の攻撃を同時に送る").count(), 0);
    await button("発展課題を開く").click();
    await noCelebration(page);
    await page.getByRole("heading", { name: "押した順・受付に届いた順・確定した順" }).waitFor();
    await button("構成を自分で試す").click();
    assert.equal(await page.locator("button[data-rerun-source]").count(), 3);
  });
});

test("設計画面は現在の図に合う案内を出し、実験の選択だけでは図を変えない", async () => {
  await inBrowser("boss-design", async ({ page, origin }) => {
    await page.goto(origin + "/challenges/world-boss/design/?mode=browser");
    const hint = page.getByText("同時に攻撃したら、誰を勝者にする？");
    await page.locator(".component-card").first().waitFor();
    assert.equal(await hint.count(), 0);
    assert.equal(await page.locator(".component-card").count(), 2);
    assert.equal(await page.locator(".operation-label").count(), 0);
    const aoi = page.getByRole("article", { name: "アオイの端末" });
    const connect = aoi.getByRole("button", { name: "つなぐ" });
    for (const viewport of [
      { width: 1265, height: 712 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(viewport);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewport.width);
      for (const item of [
        page.getByText(/勝者を1人だけ記録する/),
        ...(viewport.width > 960 ? [connect] : []),
      ]) {
        assert.ok(await item.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight));
      }
    }
    assert.equal(await page.locator("details[open]").count(), 0);
    assert.equal(await page.locator(".boss-starter .hint").count(), 0);
    assert.equal(await page.locator("#runs-heading").count(), 0);
    assert.doesNotMatch(
      await page.locator(".world-boss-columns").innerText(),
      /受付につなごう|攻撃を送る|テーブルを置こう/,
    );
    const problems = page.getByText("接続不足 3件・ヒントを見る");
    await problems.click();
    await page.getByRole("button", { name: /アオイの端末.*攻撃を送る/ }).click();
    assert.ok(await aoi.evaluate((el) => el === document.activeElement));
    await problems.click();
    await page.getByRole("button", { name: "Lambda（受付）", exact: true }).press("Enter");
    await connect.press("Enter");
    await page.getByText("接続先を選択").waitFor();
    const target = page
      .getByRole("article", { name: "Lambda（受付）", exact: true })
      .getByRole("button", { name: "ここへつなぐ" });
    await target.press("Enter");
    await page.getByText(/接続不足 2件/).waitFor();
    await page.getByRole("button", { name: /への接続（.+）を構成図から削除/ }).click();
    await problems.waitFor();
    await connect.press("Enter");
    await target.press("Enter");
    await page.getByText(/接続不足 2件/).waitFor();
    assert.equal(await page.locator("[data-declaration-item]").count(), 0);
    const menu = page.getByRole("combobox", { name: "実験メニュー" });
    await menu.selectOption("E3");
    await page.getByText(/今の図を参照の非同期構成に置き換えます/).waitFor();
    await page.getByRole("button", { name: "置き換えて開始" }).waitFor();
    await menu.selectOption("manual");
    await page.getByRole("spinbutton").fill("0");
    await page.getByText("初期HPは正の整数で入力してください。").waitFor();
    await menu.selectOption("E2");
    assert.equal(await page.locator('[data-operation="sendAttack"]').count(), 1);
    await page
      .getByRole("article", { name: "レンの端末" })
      .getByRole("button", { name: "つなぐ" })
      .click();
    await target.click();
    await page.getByText(/接続不足 1件/).waitFor();
    await page.getByRole("button", { name: "DynamoDB テーブル" }).click();
    await page
      .getByRole("article", { name: "Lambda（受付）", exact: true })
      .getByRole("button", { name: "つなぐ" })
      .click();
    await page
      .getByRole("article", { name: /DynamoDB/ })
      .getByRole("button", { name: "ここへつなぐ" })
      .click();
    await page.locator(".boss-starter [data-execution-mode=sync]").waitFor();
    await worldBossPage(page).startExperiment("E2");
    await page.locator("#runs-heading").waitFor({ state: "attached" });
    for (const width of [375, 1265]) {
      await page.setViewportSize({ width, height: 812 });
      assert.equal(await page.locator(".requirement .assessment").count(), 0);
      assert.equal(await page.locator(".run-area .assessment").count(), 1);
      assert.equal(await page.locator(".run-area details[open]").count(), 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      assert.ok(await page.locator(".terminal").first().isVisible());
      assert.ok(!(await page.locator("#runs-heading").isVisible()));
    }
  });
});

test("「最後の一撃は誰のもの？」で部品の役割と要件が最初から読める", async () => {
  await inBrowser("boss-roles", async ({ page, origin }) => {
    await page.goto(origin + "/challenges/world-boss/design/?mode=browser");
    const help = page.getByText("部品の役割", { exact: true });
    await help.waitFor();
    const role = page.getByText("HPの更新を購読中の端末に配信します。");
    await role.waitFor();
    const brief = await page.getByRole("complementary", { name: "お題の要件" }).innerText();
    assert.match(brief, /協力ゲーム/);
    assert.doesNotMatch(brief, /最初の構成/);
    assert.match(brief, /同期.*直接つなぎます/);
    assert.match(brief, /非同期.*SQS キュー → Lambda（集計）→ DynamoDB/);
    assert.match(brief, /通知.*AppSync Events.*両端末/);
    assert.match(brief, /標準キューでは、送信した順に届くとは限りません/);
    assert.doesNotMatch(brief, /設計メモ|エミュレーター|アプリ内で再現/);
    const canvas = await page.locator(".design-area").boundingBox();
    const experiments = await page.locator(".run-area").boundingBox();
    assert.ok(canvas && experiments && experiments.x >= canvas.x + canvas.width - 1);
    assert.doesNotMatch(await page.locator(".world-boss-columns").innerText(), /教材/);
  });
});

for (const width of [1280, 375])
  test(width + "pxで直結を省きSQS経由で発展までクリアする", async () => {
    await inBrowser("boss-queue-" + width, async (scene) => {
      const { page } = scene;
      await page.setViewportSize({ width, height: 812 });
      await openInBrowserMode(scene);
      const { button } = worldBossPage(page);
      await button(/最後の一撃は誰のもの？/).click();
      await button("対戦例を見る").click();
      await button("受付の後にSQSを追加").click();
      await button("集計を止めて攻撃を送る").click();
      await button("集計を再開").waitFor();
      const board = page.locator(".lesson-board");
      assert.match(await board.innerText(), /HP 1・勝者未確定/);
      assert.match(await board.innerText(), /受付済み/);
      await button("集計を再開").click();
      await checkCelebration(page, "基本要件クリア！");
      assert.equal(await page.locator(".lesson-compare").count(), 0);
      assert.match(await board.innerText(), /HP 0・勝者 アオイ/);
      await button("発展課題を開く").click();
      await button("2人の攻撃を同時に送る").click();
      await checkCelebration(page, "発展課題クリア！");
      assert.match(await board.innerText(), /HP 0・勝者 (アオイ|レン)/);
      await page.locator(".progress-summary").scrollIntoViewIfNeeded();
      await page.screenshot({ path: ".verify-evidence/ku-boss-" + width + ".png" });
    });
  });
