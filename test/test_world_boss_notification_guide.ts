import assert from "node:assert/strict";
import { test } from "node:test";
import type { ConfirmedSnapshot } from "../src/domain/worldBoss/bossState.ts";
import type { ResolvedExecution } from "../src/domain/worldBoss/configurationResolution.ts";
import { snapshotConfiguration } from "../src/domain/worldBoss/configurationSnapshot.ts";
import type { ReferenceConfiguration } from "../src/domain/worldBoss/experimentExpectation.ts";
import { experimentGuideOf, type GuideRecord } from "../src/domain/worldBoss/experimentGuide.ts";
import {
  E1_NORMAL_EXPERIMENT,
  E3_WORKER_STOP_EXPERIMENT,
  E4_DELAYED_DISPLAY_EXPERIMENT,
  EXPERIMENT_MENU,
  referenceToLoadFor,
} from "../src/domain/worldBoss/experimentMenu.ts";
import type { ExperimentStep } from "../src/domain/worldBoss/experimentProcedure.ts";
import type { ObservationLog } from "../src/domain/worldBoss/observationEvent.ts";
import { REFERENCE_CONFIGURATIONS } from "../src/domain/worldBoss/referenceConfigurations.ts";
import {
  executionOfRun,
  inapplicableReasonOf,
  NOTIFICATION_HOLD_NOT_APPLICABLE_REASON,
  REFRESH_NOT_APPLICABLE_REASON,
  WORKER_NOT_APPLICABLE_REASON,
} from "../src/domain/worldBoss/stepApplicability.ts";
import { ASYNC_NOTIFIED_CONFIGURATION } from "./world_boss_configuration_fixtures.ts";
import {
  confirmedStateRead,
  E1_CONFIRMED,
  E1_REFERENCE_SYNC_LOG,
  E3_CONFIRMED_WHILE_STOPPED,
  E3_REFERENCE_ASYNC_LOG,
  E3_REFERENCE_SYNC_LOG,
  E4_REFERENCE_NOTIFIED_LOG,
  E4_REFERENCE_SYNC_LOG,
  observationLogOf,
} from "./world_boss_fixtures.ts";

const E3_STEPS = E3_WORKER_STOP_EXPERIMENT.procedure.steps;
const E4_STEPS = E4_DELAYED_DISPLAY_EXPERIMENT.procedure.steps;
const NOTHING_DONE: GuideRecord = { executedSteps: [], observations: [] };

const executionOf = (reference: ReferenceConfiguration): ResolvedExecution => {
  const execution = executionOfRun(snapshotConfiguration(REFERENCE_CONFIGURATIONS[reference]));
  assert.ok(execution, reference);
  return execution;
};

const SYNC = executionOf("referenceSync");
const ASYNC = executionOf("referenceAsync");
const NOTIFIED = executionOf("referenceNotified");

// 記録の最後に、確定状態の読出しを一つ足す
const withReadAppended = (log: ObservationLog, snapshot: ConfirmedSnapshot): ObservationLog => {
  const runId = log[0]?.runId ?? "run-appended";
  const [read] = observationLogOf(runId, [confirmedStateRead(snapshot)]);
  assert.ok(read);
  return [...log, { ...read, sequence: log.length + 1 }];
};

const recordOf = (observations: ObservationLog): GuideRecord => ({
  executedSteps: [],
  observations,
});

const statesOf = (
  steps: ExperimentStep[],
  record: GuideRecord,
  execution?: ResolvedExecution,
): [boolean, boolean][] =>
  experimentGuideOf(steps, record, execution).steps.map((step) => [
    step.done,
    step.inapplicableReason !== null,
  ]);

test("E4 の案内は、通知を保留 → レンが押す → 見比べる → 解放 → 見比べる、の順になる", () => {
  const guide = experimentGuideOf(E4_STEPS, NOTHING_DONE, NOTIFIED);

  assert.deepEqual(
    guide.steps.map((step) => [step.instruction, step.automatic, step.inapplicableReason]),
    [
      ["実験装置の「アオイへの通知を保留」を押す", false, null],
      ["レンの端末で「攻撃する」を押す", false, null],
      [
        "観察パネルの「DB を読み出す」を押し、DB の確定状態、二人の端末の表示、押した順と確定した順を見比べる",
        false,
        null,
      ],
      ["実験装置の「アオイへの通知を解放」を押す", false, null],
      [
        "観察パネルの「DB を読み出す」を押し、DB の確定状態、二人の端末の表示、押した順と確定した順を見比べる",
        false,
        null,
      ],
    ],
  );
  assert.equal(guide.nextStepIndex, 0);
});

test("E4 の案内は、通知の構成の観測が増えるごとに一つずつ次へ進み、最後まで済む", () => {
  const nextAfter = (observationCount: number): number | null =>
    experimentGuideOf(
      E4_STEPS,
      recordOf(E4_REFERENCE_NOTIFIED_LOG.slice(0, observationCount)),
      NOTIFIED,
    ).nextStepIndex;
  const points = E4_REFERENCE_NOTIFIED_LOG.map((event) => event.point);
  const countThrough = (point: string, occurrence: number): number =>
    points.reduce(
      (found, candidate, index) =>
        found.remaining > 0 && candidate === point
          ? { remaining: found.remaining - 1, count: index + 1 }
          : found,
      { remaining: occurrence, count: 0 },
    ).count;

  assert.equal(nextAfter(0), 0);
  assert.equal(nextAfter(countThrough("notificationHoldArmed", 1)), 1);
  assert.equal(nextAfter(countThrough("pressed", 1)), 2);
  assert.equal(nextAfter(countThrough("confirmedStateRead", 1)), 3);
  assert.equal(nextAfter(countThrough("notificationReleased", 1)), 4);
  assert.equal(nextAfter(countThrough("confirmedStateRead", 2)), null);
});

test("読直しの構成で E4 を流すと、通知の保留と解放は適用不能として飛ばされ、案内は最後まで済む", () => {
  const before = experimentGuideOf(E4_STEPS, NOTHING_DONE, SYNC);
  const finished = experimentGuideOf(E4_STEPS, recordOf(E4_REFERENCE_SYNC_LOG), SYNC);

  assert.deepEqual(
    before.steps.map((step) => step.inapplicableReason),
    [
      NOTIFICATION_HOLD_NOT_APPLICABLE_REASON,
      null,
      null,
      NOTIFICATION_HOLD_NOT_APPLICABLE_REASON,
      null,
    ],
  );
  assert.equal(before.nextStepIndex, 1);
  assert.equal(finished.nextStepIndex, null);
});

test("適用不能の手順は、前の手順が済むまでは済みにならない", () => {
  assert.deepEqual(statesOf(E4_STEPS, NOTHING_DONE, SYNC), [
    [true, true],
    [false, false],
    [false, false],
    [false, true],
    [false, false],
  ]);
});

test("実行の形を渡さない案内は、適用不能を判定せず、今までどおり観測だけで進む", () => {
  assert.deepEqual(
    statesOf(E4_STEPS, recordOf(E4_REFERENCE_SYNC_LOG)).map(([, inapplicable]) => inapplicable),
    E4_STEPS.slice(1).map(() => false),
  );
  assert.equal(experimentGuideOf(E4_STEPS, recordOf(E4_REFERENCE_SYNC_LOG)).nextStepIndex, 0);
});

test("同期の構成で E3 を流すと、集計ワーカーの停止と再開は適用不能として飛ばされ、案内は最後まで済む", () => {
  const guide = experimentGuideOf(E3_STEPS, recordOf(E3_REFERENCE_SYNC_LOG), SYNC);

  assert.deepEqual(
    guide.steps.map((step) => step.inapplicableReason),
    [WORKER_NOT_APPLICABLE_REASON, null, null, WORKER_NOT_APPLICABLE_REASON, null],
  );
  assert.equal(guide.nextStepIndex, null);
});

test("非同期の構成の E3 では、どの手順も適用でき、記録どおりに最後まで済む", () => {
  assert.deepEqual(
    statesOf(E3_STEPS, recordOf(E3_REFERENCE_ASYNC_LOG), ASYNC),
    E3_STEPS.slice(1).map(() => [true, false]),
  );
});

test("確定を待つ手順を兼ねる観察は、その攻撃の結果が読出しに現れるまで済みにならない", () => {
  const resumedIndex = E3_REFERENCE_ASYNC_LOG.findIndex((event) => event.point === "workerResumed");
  const untilResumed = E3_REFERENCE_ASYNC_LOG.slice(0, resumedIndex + 1);
  const readBeforeConfirmation = (snapshot: ConfirmedSnapshot): ObservationLog =>
    withReadAppended(untilResumed, snapshot);

  const tooEarly = experimentGuideOf(
    E3_STEPS,
    recordOf(readBeforeConfirmation(E3_CONFIRMED_WHILE_STOPPED)),
    ASYNC,
  );
  const finished = experimentGuideOf(E3_STEPS, recordOf(E3_REFERENCE_ASYNC_LOG), ASYNC);

  assert.equal(tooEarly.nextStepIndex, tooEarly.steps.length - 1);
  assert.equal(finished.nextStepIndex, null);
});

test("通知の構成で E1 を流すと、表示の更新は適用不能として飛ばされ、次の観察へ進む", () => {
  const { steps } = E1_NORMAL_EXPERIMENT.procedure;
  const readOnce = experimentGuideOf(steps, recordOf(E1_REFERENCE_SYNC_LOG), NOTIFIED);
  const readTwice = experimentGuideOf(
    steps,
    recordOf(withReadAppended(E1_REFERENCE_SYNC_LOG, E1_CONFIRMED)),
    NOTIFIED,
  );

  assert.deepEqual(
    readOnce.steps.map((step) => step.inapplicableReason),
    [null, null, REFRESH_NOT_APPLICABLE_REASON, null],
  );
  assert.equal(readOnce.nextStepIndex, steps.length - 1);
  assert.equal(readTwice.nextStepIndex, null);
});

test("手順が適用できるかは、実行の形（同期か非同期か、読直しか通知か）で決まる", () => {
  const asyncNotified = executionOfRun(snapshotConfiguration(ASYNC_NOTIFIED_CONFIGURATION));
  assert.ok(asyncNotified);
  const reasonsOf = (step: ExperimentStep): (string | null)[] =>
    [SYNC, ASYNC, NOTIFIED, asyncNotified].map((execution) =>
      inapplicableReasonOf(step, execution),
    );
  const worker = WORKER_NOT_APPLICABLE_REASON;
  const hold = NOTIFICATION_HOLD_NOT_APPLICABLE_REASON;
  const refresh = REFRESH_NOT_APPLICABLE_REASON;

  assert.deepEqual(reasonsOf({ action: "stopWorker" }), [worker, null, worker, null]);
  assert.deepEqual(reasonsOf({ action: "resumeWorker" }), [worker, null, worker, null]);
  assert.deepEqual(reasonsOf({ action: "holdNotifications", playerId: "aoi" }), [
    hold,
    hold,
    null,
    null,
  ]);
  assert.deepEqual(reasonsOf({ action: "releaseNotifications", playerId: "ren" }), [
    hold,
    hold,
    null,
    null,
  ]);
  assert.deepEqual(reasonsOf({ action: "refreshTerminals" }), [null, null, refresh, refresh]);
  assert.deepEqual(reasonsOf({ action: "observe" }), [null, null, null, null]);
});

test("壊れた構成の版からは、実行の形を解決しない", () => {
  const { nodes } = snapshotConfiguration(REFERENCE_CONFIGURATIONS.referenceSync);

  assert.equal(executionOfRun({ nodes, connections: [] }), undefined);
});

test("実験メニューの E3 と E4 は、観察したい場面が現れる参照構成を持ち、その構成が合う", () => {
  const settingsOf = (execution: ResolvedExecution): (boolean | null)[] =>
    EXPERIMENT_MENU.map(({ setting }) => (setting === null ? null : setting.suits(execution)));

  assert.deepEqual(
    EXPERIMENT_MENU.map(({ id, setting }) => [id, setting?.reference ?? null]),
    [
      ["E2", null],
      ["E1", null],
      ["E3", "referenceAsync"],
      ["E4", "referenceNotified"],
    ],
  );
  assert.deepEqual(settingsOf(SYNC), [null, null, false, false]);
  assert.deepEqual(settingsOf(ASYNC), [null, null, true, false]);
  assert.deepEqual(settingsOf(NOTIFIED), [null, null, false, true]);
  EXPERIMENT_MENU.forEach(({ id, setting }) => {
    if (setting !== null) {
      assert.equal(setting.suits(executionOf(setting.reference)), true, id);
      assert.notEqual(setting.requirement, "");
    }
  });
});

test("図の構成が実験に合わないとき、または図が解決できないときだけ、参照構成を読み込む", () => {
  const loadsOf = (execution: ResolvedExecution | null): (string | null)[] =>
    EXPERIMENT_MENU.map((experiment) => referenceToLoadFor(experiment, execution));

  assert.deepEqual(loadsOf(null), [null, null, "referenceAsync", "referenceNotified"]);
  assert.deepEqual(loadsOf(SYNC), [null, null, "referenceAsync", "referenceNotified"]);
  assert.deepEqual(loadsOf(ASYNC), [null, null, null, "referenceNotified"]);
  assert.deepEqual(loadsOf(NOTIFIED), [null, null, "referenceAsync", null]);
});
