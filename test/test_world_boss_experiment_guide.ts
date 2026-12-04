import assert from "node:assert/strict";
import { test } from "node:test";
import {
  experimentGuideOf,
  setupStepsOf,
  type GuideRecord,
} from "../src/domain/worldBoss/experimentGuide.ts";
import {
  E1_NORMAL_EXPERIMENT,
  E2_LAST_HIT_EXPERIMENT,
  EXPERIMENT_MENU,
} from "../src/domain/worldBoss/experimentMenu.ts";
import {
  experimentProcedureSchema,
  type ExperimentStep,
} from "../src/domain/worldBoss/experimentProcedure.ts";
import type { ConfirmedSnapshot } from "../src/domain/worldBoss/bossState.ts";
import type { ObservationLog } from "../src/domain/worldBoss/observationEvent.ts";
import { HOLD_AOI, HOLD_REN, PRESS_AOI, PRESS_REN } from "./world_boss_experiment_harness.ts";
import {
  AOI_ATTACK_ID,
  E1_REFERENCE_SYNC_LOG,
  E2_REFERENCE_SYNC_LOG,
  REN_ATTACK_ID,
  confirmedStateRead,
  observationLogOf,
  type UnnumberedEvent,
} from "./world_boss_fixtures.ts";

const E2_STEPS = E2_LAST_HIT_EXPERIMENT.procedure.steps;
const E1_STEPS = E1_NORMAL_EXPERIMENT.procedure.steps;
const NOTHING_DONE: GuideRecord = { executedSteps: [], observations: [] };

const RELEASE_INDEX = E2_REFERENCE_SYNC_LOG.findIndex((event) => event.point === "released");

const doneOf = (steps: ExperimentStep[], record: GuideRecord): boolean[] =>
  experimentGuideOf(steps, record).steps.map((step) => step.done);

const E2_FINAL_SNAPSHOT: ConfirmedSnapshot = {
  boss: {
    confirmedHp: 0,
    stateVersion: 1,
    lastHit: { winnerPlayerId: "ren", decisiveAttackId: REN_ATTACK_ID },
  },
  attackResults: [],
};
const BEFORE_ANY_ATTACK: ConfirmedSnapshot = {
  boss: { confirmedHp: 1, stateVersion: 0, lastHit: null },
  attackResults: [],
};

const lastReadOf = (log: ObservationLog): ConfirmedSnapshot => {
  const read = log.at(-1);
  assert.ok(read?.point === "confirmedStateRead" && read.outcome.status === "observed");
  return read.outcome.response;
};

// レンの確定を見た時点の確定状態。アオイの攻撃はまだ届いていない
const renConfirmedSnapshot = (): ConfirmedSnapshot => ({
  boss: E2_FINAL_SNAPSHOT.boss,
  attackResults: lastReadOf(E2_REFERENCE_SYNC_LOG).attackResults.filter(
    (result) => result.attackId === REN_ATTACK_ID,
  ),
});

// 手で進めたときの E2 の観測記録。固定の記録の解放の前に、確定状態の読出しを一つ足す
const manualE2Log = (readBeforeRelease: ConfirmedSnapshot): ObservationLog => {
  const [read] = observationLogOf("run-e2", [confirmedStateRead(readBeforeRelease)]);
  assert.ok(read);
  return [
    ...E2_REFERENCE_SYNC_LOG.slice(0, RELEASE_INDEX),
    read,
    ...E2_REFERENCE_SYNC_LOG.slice(RELEASE_INDEX),
  ].map((event, index) => ({ ...event, sequence: index + 1 }));
};

test("実験メニューの手順は契約に適合し、最初に通す一局が先頭にある", () => {
  EXPERIMENT_MENU.forEach(({ procedure }) => {
    assert.equal(experimentProcedureSchema.safeParse(procedure).success, true);
  });
  assert.deepEqual(
    EXPERIMENT_MENU.map((experiment) => [experiment.id, experiment.procedure.initialHp]),
    [
      ["E2", 1],
      ["E1", 3],
      ["E3", 3],
      ["E4", 1],
    ],
  );
});

test("実験を選んだときに仕掛けるのは、手順の先頭に並ぶ保留だけ", () => {
  assert.deepEqual(setupStepsOf(E2_STEPS), [HOLD_AOI]);
  assert.deepEqual(setupStepsOf(E1_STEPS), []);
  assert.deepEqual(setupStepsOf([HOLD_AOI, HOLD_REN, PRESS_AOI, PRESS_REN]), [HOLD_AOI, HOLD_REN]);
  assert.deepEqual(setupStepsOf([PRESS_REN, HOLD_AOI, PRESS_AOI]), []);
  assert.deepEqual(setupStepsOf([HOLD_AOI]), [HOLD_AOI]);
  assert.deepEqual(setupStepsOf([]), []);
});

test("E2 の案内は、保留 → アオイが押す → レンが押す → レンの確定を見る → 解放 → 見比べる、の順になる", () => {
  const guide = experimentGuideOf(E2_STEPS, NOTHING_DONE);

  assert.deepEqual(
    guide.steps.map((step) => [step.instruction, step.automatic]),
    [
      ["実験装置で、アオイの次の攻撃に保留を仕掛ける", true],
      ["アオイの端末で「攻撃する」を押す", false],
      ["レンの端末で「攻撃する」を押す", false],
      ["観察パネルの「DB を読み出す」を押し、レンの攻撃が確定したかを見る", false],
      ["実験装置の「解放」で、アオイの攻撃を受付へ届ける", false],
      [
        "観察パネルの「DB を読み出す」を押し、DB の確定状態、二人の端末の表示、押した順と確定した順を見比べる",
        false,
      ],
    ],
  );
  assert.equal(guide.nextStepIndex, 0);
});

test("E2 の案内は、観測が増えるごとに一つずつ次へ進む", () => {
  const log = manualE2Log(renConfirmedSnapshot());
  const progress = (observationCount: number): number | null =>
    experimentGuideOf(E2_STEPS, {
      executedSteps: [HOLD_AOI],
      observations: log.slice(0, observationCount),
    }).nextStepIndex;

  assert.deepEqual(
    log.map((event) => event.point),
    [
      "pressed",
      "held",
      "terminalReflected",
      "pressed",
      "accepted",
      "confirmed",
      "terminalReflected",
      "confirmedStateRead",
      "released",
      "accepted",
      "confirmed",
      "terminalReflected",
      "confirmedStateRead",
    ],
  );
  assert.deepEqual([0, 1, 3, 4, 7, 8, 9, 12, 13].map(progress), [1, 2, 2, 3, 3, 4, 5, 5, null]);
});

test("レンの結果を含まない読出しでは、「レンの確定を見る」は済みにならない", () => {
  const observations = manualE2Log(BEFORE_ANY_ATTACK).slice(0, RELEASE_INDEX + 1);
  const record = { executedSteps: [HOLD_AOI], observations };

  assert.equal(observations.at(-1)?.point, "confirmedStateRead");
  assert.deepEqual(doneOf(E2_STEPS, record), [true, true, true, false, false, false]);
});

test("保留を仕掛けていなければ、後ろの観測が揃っていても先頭で止まる", () => {
  const record = { executedSteps: [], observations: E2_REFERENCE_SYNC_LOG };

  assert.deepEqual(doneOf(E2_STEPS, record), [false, false, false, false, false, false]);
});

test("順番を飛ばした操作では、飛ばした手順より後ろは済みにならない", () => {
  const renOnly = E2_REFERENCE_SYNC_LOG.filter(
    (event) => event.attackId === REN_ATTACK_ID || event.point === "confirmedStateRead",
  );
  const record = { executedSteps: [HOLD_AOI], observations: renOnly };

  assert.deepEqual(doneOf(E2_STEPS, record), [true, false, false, false, false, false]);
});

test("E1 の案内は、確定を見たあと、両方の端末が表示を更新するまで次へ進まない", () => {
  const read = E1_REFERENCE_SYNC_LOG.filter((event) => event.point === "confirmedStateRead");
  const beforeRefresh = E1_REFERENCE_SYNC_LOG.slice(0, 4);
  const refreshes = E1_REFERENCE_SYNC_LOG.slice(4, 6);
  const recordOf = (events: typeof E1_REFERENCE_SYNC_LOG): GuideRecord => ({
    executedSteps: [],
    observations: events.map((event, index) => ({ ...event, sequence: index + 1 })),
  });

  assert.deepEqual(
    experimentGuideOf(E1_STEPS, NOTHING_DONE).steps.map((step) => step.instruction),
    [
      "アオイの端末で「攻撃する」を押す",
      "観察パネルの「DB を読み出す」を押し、アオイの攻撃が確定したかを見る",
      "アオイとレンの端末で「表示を更新」を押す",
      "観察パネルの「DB を読み出す」を押し、DB の確定状態、二人の端末の表示、押した順と確定した順を見比べる",
    ],
  );
  assert.deepEqual(doneOf(E1_STEPS, recordOf(beforeRefresh)), [true, false, false, false]);
  assert.deepEqual(doneOf(E1_STEPS, recordOf([...beforeRefresh, ...read])), [
    true,
    true,
    false,
    false,
  ]);
  assert.deepEqual(
    doneOf(E1_STEPS, recordOf([...beforeRefresh, ...read, ...refreshes.slice(0, 1)])),
    [true, true, false, false],
  );
  assert.deepEqual(doneOf(E1_STEPS, recordOf([...beforeRefresh, ...read, ...refreshes, ...read])), [
    true,
    true,
    true,
    true,
  ]);
});

test("失敗した読出しでは、観察の手順は済みにならない", () => {
  const failed: UnnumberedEvent = {
    point: "confirmedStateRead",
    source: "experimentRig",
    attackId: null,
    terminalPlayerId: null,
    outcome: { status: "failed", reason: "接続できません" },
  };
  const failedRead = observationLogOf("run-1", [failed]);

  assert.deepEqual(
    doneOf([{ action: "observe" }], { executedSteps: [], observations: failedRead }),
    [false],
  );
});

test("同時解放と決定打の再送を含む手順も、案内の文にできる", () => {
  const steps: ExperimentStep[] = [
    HOLD_AOI,
    HOLD_REN,
    PRESS_AOI,
    PRESS_REN,
    { action: "releaseTogether", attackIds: [AOI_ATTACK_ID, REN_ATTACK_ID] },
    { action: "resendDecisive" },
    { action: "refreshTerminals", playerIds: ["ren"] },
  ];

  assert.deepEqual(
    experimentGuideOf(steps, NOTHING_DONE)
      .steps.slice(4)
      .map((step) => step.instruction),
    [
      "実験装置の「保留中の攻撃を同時に解放」を押す",
      "決定打の再送を行う",
      "レンの端末で「表示を更新」を押す",
    ],
  );
});
