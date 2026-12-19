import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compareRuns,
  DIFFERENT_CONDITIONS_CAUTION,
  LOCAL_ONLY_CAUTION,
  RACE_CAUTION,
  SAME_CONFIGURATION_CAUTION,
  type ComparisonRow,
  type ComparisonSectionId,
  type RunComparison,
} from "../src/domain/worldBoss/runComparison.ts";
import { rerunPlanOf } from "../src/domain/worldBoss/rerunPlan.ts";
import { lastWinnerReadingOf } from "../src/domain/worldBoss/runReading.ts";
import type { RunRecord } from "../src/domain/worldBoss/runRecords.ts";
import { HOLD_AOI, PRESS_AOI } from "./world_boss_experiment_harness.ts";
import {
  E1_NORMAL,
  E2_LAST_HIT,
  E3_WORKER_STOPPED,
  E4_DELAYED_DISPLAY,
  E5_SIMULTANEOUS_AND_RESEND,
} from "./world_boss_fixtures.ts";
import { handOperatedE2Record, recordAfterProcedure } from "./world_boss_rerun_harness.ts";

const rowsOf = (comparison: RunComparison, sectionId: ComparisonSectionId): ComparisonRow[] =>
  comparison.sections.find((section) => section.id === sectionId)?.rows ?? [];

const rowOf = (
  comparison: RunComparison,
  sectionId: ComparisonSectionId,
  label: RegExp,
): ComparisonRow => {
  const row = rowsOf(comparison, sectionId).find((candidate) => label.test(candidate.label));
  assert.ok(row, `${sectionId} に ${String(label)} の行がありません`);
  return row;
};

const verdictsOf = (comparison: RunComparison, sectionId: ComparisonSectionId): string[] =>
  rowsOf(comparison, sectionId).map((row) => row.verdict);

const e2On = (reference: "referenceSync" | "referenceAsync"): Promise<RunRecord> =>
  recordAfterProcedure(E2_LAST_HIT.procedure, reference);

// 確定状態を一度も読み出していない記録
const withoutStateReads = (record: RunRecord): RunRecord => ({
  ...record,
  observations: record.observations.filter((event) => event.point !== "confirmedStateRead"),
});

const withFailedLastRead = (record: RunRecord): RunRecord => ({
  ...record,
  observations: [
    ...record.observations,
    {
      runId: record.run.runId,
      sequence: record.observations.length + 1,
      point: "confirmedStateRead",
      source: "experimentRig",
      attackId: null,
      terminalPlayerId: null,
      outcome: { status: "failed", reason: "接続できません" },
    },
  ],
});

test("E2 を同期と非同期で比べると、勝者は同じで、攻撃への応答が違う", async () => {
  const comparison = compareRuns(await e2On("referenceSync"), await e2On("referenceAsync"));
  const aoi = rowOf(comparison, "responses", /アオイの攻撃/);
  const ren = rowOf(comparison, "responses", /レンの攻撃/);
  const finalState = rowOf(comparison, "finalState", /確定HP・勝者・決定打/);

  assert.deepEqual(
    [aoi.left.text, aoi.right.text, aoi.verdict],
    ["確定を待った応答：討伐後のため不成立", "受付済み（確定を待たずに応答）", "different"],
  );
  assert.deepEqual(
    [ren.left.text, ren.right.text, ren.verdict],
    ["確定を待った応答：命中確定", "受付済み（確定を待たずに応答）", "different"],
  );
  assert.equal(finalState.verdict, "same");
  assert.match(finalState.left.text, /確定HP 0.*勝者 レン（決定打 攻撃ID attack-ren-1）/);
  assert.deepEqual(comparison.conditionDifferences, []);
});

test("各列は、どの構成の、どの実行で生じた結果かを持つ", async () => {
  const sync = await e2On("referenceSync");
  const asynchronous = await e2On("referenceAsync");
  const comparison = compareRuns(sync, asynchronous);

  assert.equal(comparison.left.runId, sync.run.runId);
  assert.equal(comparison.left.configurationSummary, "同期・読直し");
  assert.equal(comparison.right.configurationSummary, "非同期・読直し");
  assert.equal(comparison.left.initialHp, 1);
  assert.equal(comparison.left.lastHitRule, null);
});

test("構成の違いは、実行の形・表示の作り方・図の線の差分で示す", async () => {
  const comparison = compareRuns(await e2On("referenceSync"), await e2On("referenceAsync"));

  assert.deepEqual(verdictsOf(comparison, "configuration"), ["different", "same"]);
  assert.match(rowOf(comparison, "configuration", /実行の形/).left.text, /^同期（/);
  assert.match(rowOf(comparison, "configuration", /実行の形/).right.text, /^非同期（/);
  assert.equal(comparison.sameConfiguration, false);
  assert.deepEqual(comparison.lineDifferences.onlyInLeft, [
    "「Lambda（受付）」から「boss-state」への「HP を条件付き更新」",
  ]);
  assert.deepEqual(comparison.lineDifferences.onlyInRight.toSorted(), [
    "「Lambda（受付）」から「attack-queue」への「受理した攻撃を格納」",
    "「Lambda（集計）」から「boss-state」への「HP を条件付き更新」",
    "「attack-queue」から「Lambda（集計）」への「格納された攻撃を受信」",
  ]);
});

test("同じ構成どうしの比較は、線の差分が無く、構成が同じだと添える", async () => {
  const comparison = compareRuns(await e2On("referenceSync"), await e2On("referenceSync"));

  assert.equal(comparison.sameConfiguration, true);
  assert.deepEqual(comparison.lineDifferences, { onlyInLeft: [], onlyInRight: [] });
  assert.deepEqual(comparison.cautions, [SAME_CONFIGURATION_CAUTION, LOCAL_ONLY_CAUTION]);
  assert.ok(
    comparison.sections.every((section) => section.rows.every((row) => row.verdict === "same")),
  );
});

test("片方が未観察の行は、同じとも違うとも判定しない", async () => {
  const observedRun = await e2On("referenceSync");
  const comparison = compareRuns(observedRun, withoutStateReads(await e2On("referenceAsync")));
  const finalState = rowOf(comparison, "finalState", /確定HP・勝者・決定打/);

  assert.equal(finalState.verdict, "unobserved");
  assert.equal(finalState.left.status, "observed");
  assert.deepEqual(finalState.right, {
    status: "unobserved",
    text: "この実行では、DB を読み出していません",
  });
  assert.deepEqual(verdictsOf(comparison, "stateReads"), [
    "unobserved",
    "unobserved",
    "unobserved",
  ]);
});

test("両方が未観察でも、同じとは判定しない", async () => {
  const record = withoutStateReads(await e2On("referenceSync"));
  const comparison = compareRuns(record, record);

  assert.equal(rowOf(comparison, "finalState", /確定HP・勝者・決定打/).verdict, "unobserved");
  assert.deepEqual(rowsOf(comparison, "stateReads"), []);
  assert.deepEqual(lastWinnerReadingOf(record), { status: "unobserved", text: "未観察" });
});

test("最後の読出しに失敗した実行は、前に読めた確定状態を示さず未観察にする", async () => {
  const record = await e2On("referenceSync");
  const comparison = compareRuns(record, withFailedLastRead(record));
  const finalState = rowOf(comparison, "finalState", /確定HP・勝者・決定打/);
  const failedRead = rowOf(comparison, "stateReads", /2 回目.*DB の確定HP/);

  assert.equal(finalState.verdict, "unobserved");
  assert.equal(finalState.right.status, "unobserved");
  assert.match(finalState.right.text, /最後の読出しに失敗しました（接続できません）/);
  assert.doesNotMatch(finalState.right.text, /勝者/);
  assert.equal(failedRead.left.text, "この実行に、この回の読出しはありません");
  assert.match(failedRead.right.text, /読出しに失敗しました/);
  assert.equal(failedRead.verdict, "unobserved");
});

test("E3 を非同期と同期で比べると、停止中の読出しと、適用不能だった手順が違う", async () => {
  const comparison = compareRuns(
    await recordAfterProcedure(E3_WORKER_STOPPED.procedure, "referenceAsync"),
    await recordAfterProcedure(E3_WORKER_STOPPED.procedure, "referenceSync"),
  );
  const whileStopped = rowOf(comparison, "stateReads", /1 回目.*DB の確定HP/);
  const inapplicable = rowOf(comparison, "inapplicable", /適用不能/);

  assert.match(whileStopped.left.text, /^確定HP 3／/);
  assert.match(whileStopped.right.text, /^確定HP 2／/);
  assert.equal(whileStopped.verdict, "different");
  assert.equal(rowOf(comparison, "stateReads", /2 回目.*DB の確定HP/).verdict, "same");
  assert.deepEqual(
    [inapplicable.left.text, inapplicable.right.text, inapplicable.verdict],
    ["なし", "集計ワーカーの停止、集計ワーカーの再開", "different"],
  );
});

test("E4 を通知と読直しで比べると、解放後のアオイの端末の表示と、適用不能だった手順が違う", async () => {
  const comparison = compareRuns(
    await recordAfterProcedure(E4_DELAYED_DISPLAY.procedure, "referenceNotified"),
    await recordAfterProcedure(E4_DELAYED_DISPLAY.procedure, "referenceSync"),
  );
  const heldAoi = rowOf(comparison, "stateReads", /1 回目.*アオイの端末/);
  const releasedAoi = rowOf(comparison, "stateReads", /2 回目.*アオイの端末/);
  const inapplicable = rowOf(comparison, "inapplicable", /適用不能/);

  assert.match(heldAoi.left.text, /^表示HP 1／最終受信バージョン 0／/);
  assert.equal(heldAoi.verdict, "same");
  assert.match(releasedAoi.left.text, /^表示HP 0／最終受信バージョン 1／/);
  assert.match(releasedAoi.right.text, /^表示HP 1／最終受信バージョン 0／/);
  assert.equal(releasedAoi.verdict, "different");
  assert.equal(rowOf(comparison, "stateReads", /1 回目.*DB の確定HP/).verdict, "same");
  assert.equal(inapplicable.left.text, "なし");
  assert.equal(inapplicable.right.text, "通知の保留（アオイ）、通知の解放（アオイ）");
  assert.deepEqual(verdictsOf(comparison, "configuration"), ["same", "different"]);
});

test("同時解放を含む実行の比較にだけ、勝者は毎回同じとは限らないと添える", async () => {
  const e5 = await recordAfterProcedure(E5_SIMULTANEOUS_AND_RESEND.procedure, "referenceSync");
  const e2 = await e2On("referenceSync");

  assert.ok(compareRuns(e5, e5).cautions.includes(RACE_CAUTION));
  assert.ok(compareRuns(e2, e5).cautions.includes(RACE_CAUTION));
  assert.ok(!compareRuns(e2, e2).cautions.includes(RACE_CAUTION));
  assert.match(RACE_CAUTION, /並行競争の勝者は毎回同じとは限りません/);
});

test("入力と制御条件が違えば、どこが違うかを示し、構成の違いとは限らないと添える", async () => {
  const comparison = compareRuns(
    await recordAfterProcedure(E1_NORMAL.procedure, "referenceSync"),
    await e2On("referenceSync"),
  );

  assert.equal(comparison.conditionDifferences.length, 2);
  assert.equal(comparison.conditionDifferences[0], "初期HP が違います：左は 3、右は 1");
  assert.match(
    comparison.conditionDifferences[1] ?? "",
    /^1 番目の手順が違います：左は「押下（アオイ.*）」、右は「保留（攻撃ID attack-aoi-1.*）」$/,
  );
  assert.ok(comparison.cautions.includes(DIFFERENT_CONDITIONS_CAUTION));
  assert.deepEqual(verdictsOf(comparison, "conditions"), ["different", "different"]);
});

test("手順の数だけが違うときは、足りない側を手順なしと示す", async () => {
  const full = await e2On("referenceSync");
  const shorter = { ...full, executedSteps: [HOLD_AOI, PRESS_AOI] };

  assert.deepEqual(compareRuns(full, shorter).conditionDifferences, [
    "3 番目の手順が違います：左は「押下（レン、攻撃ID attack-ren-1、ダメージ 1）」、右は手順なし",
  ]);
});

test("観測を待つ手順の有無は、入力と制御条件の違いに数えない", async () => {
  const byHand = await handOperatedE2Record("referenceSync");
  const plan = rerunPlanOf(byHand);
  assert.equal(plan.status, "reproducible");
  const rerun = await recordAfterProcedure(plan.procedure, "referenceAsync");
  const comparison = compareRuns(byHand, rerun);

  assert.ok(rerun.executedSteps.length > byHand.executedSteps.length);
  assert.deepEqual(comparison.conditionDifferences, []);
  assert.deepEqual(verdictsOf(comparison, "conditions"), ["same", "same"]);
});

test("片方の実行にしか無い攻撃の応答は未観察、保留されたままの攻撃は応答なしと示す", async () => {
  const held = { ...(await e2On("referenceSync")) };
  const heldOnly: RunRecord = {
    ...held,
    observations: held.observations.filter((event) => event.sequence <= 3),
  };
  const comparison = compareRuns(
    heldOnly,
    await recordAfterProcedure(E1_NORMAL.procedure, "referenceSync"),
  );
  const aoi = rowOf(comparison, "responses", /アオイの攻撃/);

  assert.equal(aoi.left.text, "応答なし（送信中のまま。受付に届いていない）");
  assert.equal(aoi.verdict, "different");
  assert.deepEqual(rowsOf(comparison, "responses").length, 1);
  assert.deepEqual(
    compareRuns(
      await e2On("referenceSync"),
      await recordAfterProcedure(E1_NORMAL.procedure, "referenceSync"),
    )
      .sections.find((section) => section.id === "responses")
      ?.rows.map((row) => [row.right.status, row.verdict]),
    [
      ["observed", "different"],
      ["unobserved", "unobserved"],
    ],
  );
});

test("順序は、観測の無いものを未観察にし、あるものを押した順・受付順・確定順で並べる", async () => {
  const sync = await e2On("referenceSync");
  const comparison = compareRuns(sync, { ...sync, observations: [] });
  const accepted = rowOf(comparison, "orders", /受付に届いた順/);

  assert.equal(
    rowOf(comparison, "orders", /押した順/).left.text,
    "アオイ（attack-aoi-1） → レン（attack-ren-1）",
  );
  assert.equal(accepted.left.text, "レン（attack-ren-1） → アオイ（attack-aoi-1）");
  assert.deepEqual(accepted.right, { status: "unobserved", text: "この順序の観測はありません" });
  assert.deepEqual(verdictsOf(comparison, "orders"), ["unobserved", "unobserved", "unobserved"]);
});
