import assert from "node:assert/strict";
import { test } from "node:test";
import { snapshotConfiguration } from "../src/domain/worldBoss/configurationSnapshot.ts";
import type { ReferenceConfiguration } from "../src/domain/worldBoss/experimentExpectation.ts";
import type { ExperimentStep } from "../src/domain/worldBoss/experimentProcedure.ts";
import { REFERENCE_CONFIGURATIONS } from "../src/domain/worldBoss/referenceConfigurations.ts";
import { rerunPlanOf, type RerunPlan } from "../src/domain/worldBoss/rerunPlan.ts";
import type { RunRecord } from "../src/domain/worldBoss/runRecords.ts";
import { HOLD_AOI, PRESS_AOI, PRESS_REN } from "./world_boss_experiment_harness.ts";
import {
  accepted,
  AOI_ATTACK_ID,
  confirmed,
  confirmedStateRead,
  E1_CONFIRMED,
  E2_LAST_HIT,
  E3_CONFIRMED_WHILE_STOPPED,
  E3_WORKER_STOPPED,
  E4_DELAYED_DISPLAY,
  E5_SIMULTANEOUS_AND_RESEND,
  enqueued,
  failedAcceptance,
  observationLogOf,
  pressed,
  workerSwitched,
  type UnnumberedEvent,
} from "./world_boss_fixtures.ts";
import {
  handOperatedE2Record,
  recordAfterProcedure,
  WAIT_AOI_CONFIRMED,
  WAIT_REN_CONFIRMED,
} from "./world_boss_rerun_harness.ts";
import { FIXED_NOW } from "./world_boss_run_harness.ts";

const OBSERVE: ExperimentStep = { action: "observe" };
const STOP_WORKER: ExperimentStep = { action: "stopWorker" };
const RELEASE_AOI: ExperimentStep = { action: "release", attackId: AOI_ATTACK_ID };
const E1_HP = 3;
const [AOI_HIT] = E1_CONFIRMED.attackResults;
assert.ok(AOI_HIT);

type Crafted = {
  reference: ReferenceConfiguration;
  steps: ExperimentStep[];
  starts: number[];
  events: UnnumberedEvent[];
};

// 観測番号は events の並び順。starts は、各手順を始めた時点で記録済みだった最後の観測番号
const craftedRecord = ({ reference, steps, starts, events }: Crafted): RunRecord => ({
  run: {
    runId: "run-crafted",
    initialHp: E1_HP,
    configuration: snapshotConfiguration(REFERENCE_CONFIGURATIONS[reference]),
    declaration: {},
    rerunOfRunId: null,
    startedAt: FIXED_NOW,
    endedAt: null,
  },
  executedSteps: steps,
  stepStartSequences: starts,
  observations: observationLogOf("run-crafted", events),
});

const reproducible = (plan: RerunPlan): Extract<RerunPlan, { status: "reproducible" }> => {
  assert.equal(plan.status, "reproducible", JSON.stringify(plan));
  return plan;
};

const reasonsOf = (plan: RerunPlan): string[] => {
  assert.equal(plan.status, "notReproducible", JSON.stringify(plan));
  return plan.reasons;
};

test("実験メニューの手順を流した実行からは、同じ手順と初期HP が、注意なしで組み立つ", async () => {
  const plan = reproducible(
    rerunPlanOf(await recordAfterProcedure(E2_LAST_HIT.procedure, "referenceSync")),
  );

  assert.deepEqual(plan.procedure, E2_LAST_HIT.procedure);
  assert.deepEqual(plan.notes, []);
});

test("手で操作した実行では、各手順より前に確定していた攻撃の確定を、その手順の前で待つ", async () => {
  const plan = reproducible(rerunPlanOf(await handOperatedE2Record("referenceSync")));

  assert.deepEqual(plan.procedure, {
    initialHp: 1,
    steps: [
      HOLD_AOI,
      PRESS_AOI,
      PRESS_REN,
      WAIT_REN_CONFIRMED,
      OBSERVE,
      RELEASE_AOI,
      WAIT_AOI_CONFIRMED,
      OBSERVE,
    ],
  });
  assert.deepEqual(plan.notes, []);
});

test("組み立てた手順は、実行ID も観測も持たず、入力と制御条件だけを持つ", async () => {
  const plan = reproducible(rerunPlanOf(await handOperatedE2Record("referenceSync")));

  assert.deepEqual(Object.keys(plan.procedure).toSorted(), ["initialHp", "steps"]);
  assert.doesNotMatch(JSON.stringify(plan.procedure), /run-|sequence/);
});

test("同じ攻撃の確定を二度は待たない", async () => {
  const plan = reproducible(rerunPlanOf(await handOperatedE2Record("referenceSync")));
  const waits = plan.procedure.steps.filter((step) => step.action === "awaitObservation");

  assert.deepEqual(waits, [WAIT_REN_CONFIRMED, WAIT_AOI_CONFIRMED]);
});

test("確定より前に観察した並びは、待ちを補わず、処理の速さで決まったと注意する", () => {
  const plan = reproducible(
    rerunPlanOf(
      craftedRecord({
        reference: "referenceAsync",
        steps: [PRESS_AOI, OBSERVE],
        starts: [0, 3],
        events: [
          pressed(AOI_ATTACK_ID, "aoi"),
          accepted(AOI_ATTACK_ID, "aoi"),
          enqueued(AOI_ATTACK_ID, "aoi", "message-1"),
          confirmedStateRead(E3_CONFIRMED_WHILE_STOPPED),
          confirmed(AOI_HIT),
        ],
      }),
    ),
  );

  assert.deepEqual(plan.procedure.steps, [PRESS_AOI, OBSERVE]);
  assert.equal(plan.notes.length, 1);
  assert.match(plan.notes[0] ?? "", /確定状態の観察.*attack-aoi-1 の確定より前.*処理の速さ/);
});

test("集計ワーカーの停止が効いていた実行では、停止中の未確定を注意にしない", async () => {
  const plan = reproducible(
    rerunPlanOf(await recordAfterProcedure(E3_WORKER_STOPPED.procedure, "referenceAsync")),
  );

  assert.deepEqual(plan.procedure, E3_WORKER_STOPPED.procedure);
  assert.deepEqual(plan.notes, []);
});

test("停止が適用不能だった実行では、停止から再開までの確定を待たず、その旨を注意する", async () => {
  const plan = reproducible(
    rerunPlanOf(await recordAfterProcedure(E3_WORKER_STOPPED.procedure, "referenceSync")),
  );

  assert.deepEqual(plan.procedure, E3_WORKER_STOPPED.procedure);
  assert.equal(plan.notes.length, 1);
  assert.match(plan.notes[0] ?? "", /集計ワーカーの停止が適用不能.*確定を待たずに進めます/);
});

test("停止し終わるまでに確定した攻撃は、集計ワーカーを止める前に待つ", () => {
  const plan = reproducible(
    rerunPlanOf(
      craftedRecord({
        reference: "referenceAsync",
        steps: [PRESS_AOI, STOP_WORKER, OBSERVE],
        starts: [0, 3, 5],
        events: [
          pressed(AOI_ATTACK_ID, "aoi"),
          accepted(AOI_ATTACK_ID, "aoi"),
          enqueued(AOI_ATTACK_ID, "aoi", "message-1"),
          confirmed(AOI_HIT),
          workerSwitched("workerStopped"),
          confirmedStateRead(E1_CONFIRMED),
        ],
      }),
    ),
  );

  assert.deepEqual(plan.procedure.steps, [PRESS_AOI, WAIT_AOI_CONFIRMED, STOP_WORKER, OBSERVE]);
});

test("通知の保留と解放、同時解放、決定打の再送は手順に残り、再送には注意が付く", async () => {
  const e4 = reproducible(
    rerunPlanOf(await recordAfterProcedure(E4_DELAYED_DISPLAY.procedure, "referenceNotified")),
  );
  const e5 = reproducible(
    rerunPlanOf(await recordAfterProcedure(E5_SIMULTANEOUS_AND_RESEND.procedure, "referenceSync")),
  );

  assert.deepEqual(e4.procedure, E4_DELAYED_DISPLAY.procedure);
  assert.deepEqual(e4.notes, []);
  assert.deepEqual(e5.procedure, E5_SIMULTANEOUS_AND_RESEND.procedure);
  assert.equal(e5.notes.length, 1);
  assert.match(e5.notes[0] ?? "", /決定打の再送.*同じ攻撃とは限りません/);
});

test("キューへの登録を待つ手順は省き、省いたことを注意する", () => {
  const waitEnqueued: ExperimentStep = {
    action: "awaitObservation",
    attackId: AOI_ATTACK_ID,
    point: "enqueued",
  };
  const plan = reproducible(
    rerunPlanOf(
      craftedRecord({
        reference: "referenceAsync",
        steps: [PRESS_AOI, waitEnqueued],
        starts: [0, 3],
        events: [
          pressed(AOI_ATTACK_ID, "aoi"),
          accepted(AOI_ATTACK_ID, "aoi"),
          enqueued(AOI_ATTACK_ID, "aoi", "message-1"),
        ],
      }),
    ),
  );

  assert.deepEqual(plan.procedure.steps, [PRESS_AOI]);
  assert.match(plan.notes.join(), /キューへの登録.*省きました/);
});

test("元の実行で失敗していた攻撃は、手順に残し、結果が変わりうると注意する", () => {
  const plan = reproducible(
    rerunPlanOf(
      craftedRecord({
        reference: "referenceSync",
        steps: [PRESS_AOI, OBSERVE],
        starts: [0, 2],
        events: [pressed(AOI_ATTACK_ID, "aoi"), failedAcceptance(AOI_ATTACK_ID, "aoi")],
      }),
    ),
  );

  assert.deepEqual(plan.procedure.steps, [PRESS_AOI, OBSERVE]);
  assert.equal(plan.notes.length, 1);
  assert.match(plan.notes[0] ?? "", /attack-aoi-1 の受付が失敗.*接続できません.*変わりえます/);
});

test("何も操作していない実行は、流し直す入力が無いと断る", () => {
  const reasons = reasonsOf(
    rerunPlanOf(craftedRecord({ reference: "referenceSync", steps: [], starts: [], events: [] })),
  );

  assert.equal(reasons.length, 1);
  assert.match(reasons[0] ?? "", /流し直す入力がありません/);
});

test("手順を始めた位置の記録が欠けていれば、確定を待つ箇所を決められないと断る", () => {
  const reasons = reasonsOf(
    rerunPlanOf(
      craftedRecord({
        reference: "referenceSync",
        steps: [PRESS_AOI, OBSERVE],
        starts: [0],
        events: [pressed(AOI_ATTACK_ID, "aoi")],
      }),
    ),
  );

  assert.match(reasons.join(), /数が合わない/);
});

test("規則に反する手順の記録は、理由を添えて断る", () => {
  const reasons = reasonsOf(
    rerunPlanOf(
      craftedRecord({ reference: "referenceSync", steps: [RELEASE_AOI], starts: [0], events: [] }),
    ),
  );

  assert.match(reasons.join(), /保留中で押下済みの攻撃だけを解放できます/);
});
