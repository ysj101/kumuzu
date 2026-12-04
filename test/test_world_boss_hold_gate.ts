import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { attackProgressesOf } from "../src/domain/worldBoss/attackProgress.ts";
import type { HoldAttackRequest } from "../src/domain/worldBoss/experimentControl.ts";
import { attackOrdersOf } from "../src/domain/worldBoss/observationOrder.ts";
import { receiveAttack } from "../src/runner/worldBoss/attackReception.ts";
import { readExperimentRecord } from "../src/runner/worldBoss/experimentRig.ts";
import {
  armHold,
  pressAttack,
  releaseAttacks,
  resendDecisiveAttack,
} from "../src/runner/worldBoss/holdGate.ts";
import { awaitObservation } from "../src/runner/worldBoss/procedureRunner.ts";
import { endRun } from "../src/runner/worldBoss/runManager.ts";
import { createMemoryWorldBossStore } from "./memory_world_boss_store.ts";
import {
  UNREACHABLE_REASON,
  UNREACHABLE_WORLD_BOSS_STORE,
} from "./unreachable_world_boss_store.ts";
import {
  AOI_ATTACK,
  HOLD_AOI,
  PRESS_AOI,
  PRESS_REN,
  REN_ATTACK,
  assertMatchesExpectation,
  createGate,
  observedFactsOf,
  startedExperiment,
  storeGatingCommitOf,
  storedSnapshot,
} from "./world_boss_experiment_harness.ts";
import {
  AOI_ATTACK_ID,
  E2_LAST_HIT,
  E2_REFERENCE_SYNC_LOG,
  E5_SIMULTANEOUS_AND_RESEND,
  REN_ATTACK_ID,
} from "./world_boss_fixtures.ts";

const HOLD_AOI_REQUEST: HoldAttackRequest = {
  attackId: AOI_ATTACK_ID,
  holdPoint: "beforeAcceptance",
};
const HOLD_REN_REQUEST: HoldAttackRequest = { ...HOLD_AOI_REQUEST, attackId: REN_ATTACK_ID };
const E2_INITIAL_HP = E2_LAST_HIT.procedure.initialHp;
// 門が開かないまま進めなくなったら、待ち続けずに失敗にする
const GATED_TEST_LIMIT_MS = 5_000;
const GATED = { timeout: GATED_TEST_LIMIT_MS };

const E2_FACTS_WITHOUT_TERMINALS_AND_READ = observedFactsOf(
  E2_REFERENCE_SYNC_LOG.filter(
    (event) => event.point !== "terminalReflected" && event.point !== "confirmedStateRead",
  ),
);

test(
  "E2: アオイを保留してアオイ、レンの順に押し、レンの確定を待ってから解放すると、勝者はレンでアオイは討伐後のため不成立になる",
  GATED,
  async () => {
    const gate = createGate();
    const store = storeGatingCommitOf(createMemoryWorldBossStore(), REN_ATTACK_ID, gate);
    const { dependencies, runId } = await startedExperiment(E2_INITIAL_HP, { store });

    assert.deepEqual(armHold(dependencies, runId, HOLD_AOI_REQUEST), {
      status: "holdArmed",
      ...HOLD_AOI_REQUEST,
    });
    const aoiPress = await pressAttack(dependencies, runId, AOI_ATTACK);
    assert.deepEqual(aoiPress, { status: "held", ...HOLD_AOI_REQUEST });
    assert.deepEqual((await storedSnapshot(dependencies, runId)).attackResults, []);

    const renPressing = pressAttack(dependencies, runId, REN_ATTACK);
    const renConfirmation = awaitObservation(dependencies, runId, {
      action: "awaitObservation",
      attackId: REN_ATTACK_ID,
      point: "confirmed",
    });
    const waited = { settled: false };
    void renConfirmation.then(() => {
      waited.settled = true;
    });
    await nextTurn();
    assert.equal(waited.settled, false);
    gate.open();
    const renPress = await renPressing;
    assert.deepEqual(await renConfirmation, { status: "observationRecorded", sequence: 5 });

    const release = await releaseAttacks(dependencies, runId, [AOI_ATTACK_ID]);

    assert.equal(renPress.status, "confirmed");
    assert.equal(release.status, "released");
    const confirmed = await storedSnapshot(dependencies, runId);
    const log = dependencies.observations.read(runId);
    assert.deepEqual(release.deliveries, [
      {
        attackId: AOI_ATTACK_ID,
        playerId: "aoi",
        response: { status: "confirmed", result: confirmed.attackResults[1], newlyConfirmed: true },
      },
    ]);
    assert.deepEqual(confirmed.boss.lastHit, {
      winnerPlayerId: "ren",
      decisiveAttackId: REN_ATTACK_ID,
    });
    assert.equal(confirmed.attackResults[1]?.outcome, "rejectedAfterDefeat");
    assertMatchesExpectation(E2_LAST_HIT, confirmed, log);
    assert.deepEqual(attackOrdersOf(log), {
      pressed: [AOI_ATTACK_ID, REN_ATTACK_ID],
      accepted: [REN_ATTACK_ID, AOI_ATTACK_ID],
      confirmed: [REN_ATTACK_ID, AOI_ATTACK_ID],
    });
    assert.deepEqual(observedFactsOf(log), E2_FACTS_WITHOUT_TERMINALS_AND_READ);
  },
);

test("E2 のあとに攻撃を重ねても、勝者も決定打も上書きされず、アオイの押下が先だった事実も残る", async () => {
  const { dependencies, runId } = await startedExperiment(E2_INITIAL_HP);
  armHold(dependencies, runId, HOLD_AOI_REQUEST);
  await pressAttack(dependencies, runId, AOI_ATTACK);
  await pressAttack(dependencies, runId, REN_ATTACK);
  await releaseAttacks(dependencies, runId, [AOI_ATTACK_ID]);
  const afterE2 = await storedSnapshot(dependencies, runId);

  const later = await pressAttack(dependencies, runId, { ...AOI_ATTACK, attackId: "attack-aoi-2" });
  const aoiAgain = await pressAttack(dependencies, runId, AOI_ATTACK);
  const decisiveAgain = await resendDecisiveAttack(dependencies, runId);

  assert.equal(later.status === "confirmed" && later.result.outcome, "rejectedAfterDefeat");
  assert.deepEqual(aoiAgain, {
    status: "confirmed",
    result: afterE2.attackResults[1],
    newlyConfirmed: false,
  });
  assert.deepEqual(decisiveAgain, {
    status: "confirmed",
    result: afterE2.attackResults[0],
    newlyConfirmed: false,
  });
  const confirmed = await storedSnapshot(dependencies, runId);
  assert.deepEqual(confirmed.boss, afterE2.boss);
  assert.equal(confirmed.boss.lastHit?.winnerPlayerId, "ren");
  const log = dependencies.observations.read(runId);
  assert.deepEqual(attackOrdersOf(log).pressed, [AOI_ATTACK_ID, REN_ATTACK_ID, "attack-aoi-2"]);
  assert.deepEqual(
    attackProgressesOf(log).map((progress) => [progress.attackId, progress.result?.outcome]),
    [
      [AOI_ATTACK_ID, "rejectedAfterDefeat"],
      [REN_ATTACK_ID, "hitConfirmed"],
      ["attack-aoi-2", "rejectedAfterDefeat"],
    ],
  );
  assert.deepEqual(readExperimentRecord(dependencies, runId), {
    status: "read",
    run: dependencies.registry.find(runId),
    executedSteps: [
      HOLD_AOI,
      PRESS_AOI,
      PRESS_REN,
      { action: "release", attackId: AOI_ATTACK_ID },
      { ...PRESS_AOI, attackId: "attack-aoi-2" },
      PRESS_AOI,
      { action: "resendDecisive" },
    ],
    stepStartSequences: [0, 0, 2, 5, 8, 11, 14],
    observations: log,
  });
});

test("保留を仕掛けていない押下は、受付に届いた攻撃と同じ確定結果を返す", async () => {
  const { dependencies, runId } = await startedExperiment(3);
  const direct = await startedExperiment(3);

  const pressed = await pressAttack(dependencies, runId, AOI_ATTACK);

  assert.deepEqual(pressed, await receiveAttack(direct.dependencies, direct.runId, AOI_ATTACK));
  assert.deepEqual(
    dependencies.observations.read(runId).map((event) => [event.point, event.source]),
    [
      ["pressed", "terminal"],
      ["accepted", "reception"],
      ["confirmed", "database"],
    ],
  );
});

test("保留中の攻撃は受付にも保存先にも届かず、押し直しても止めている攻撃は一つのまま", async () => {
  const { dependencies, runId } = await startedExperiment(3);
  armHold(dependencies, runId, HOLD_AOI_REQUEST);

  const first = await pressAttack(dependencies, runId, AOI_ATTACK);
  const again = await pressAttack(dependencies, runId, AOI_ATTACK);

  assert.deepEqual(first, { status: "held", ...HOLD_AOI_REQUEST });
  assert.deepEqual(again, first);
  const log = dependencies.observations.read(runId);
  assert.deepEqual(
    log.map((event) => [event.point, event.source]),
    [
      ["pressed", "terminal"],
      ["held", "experimentRig"],
      ["pressed", "terminal"],
    ],
  );
  assert.equal(attackProgressesOf(log)[0]?.heldNow, true);
  assert.deepEqual(await storedSnapshot(dependencies, runId), {
    boss: { confirmedHp: 3, stateVersion: 0, lastHit: null },
    attackResults: [],
  });

  const release = await releaseAttacks(dependencies, runId, [AOI_ATTACK_ID]);

  assert.equal(release.status === "released" && release.deliveries.length, 1);
  assert.equal((await storedSnapshot(dependencies, runId)).boss.confirmedHp, 2);
  assert.deepEqual(attackOrdersOf(dependencies.observations.read(runId)).accepted, [AOI_ATTACK_ID]);
});

test(
  "同時解放は、全員の解放を記録してから届け始め、どの攻撃も他の攻撃の確定を待たない",
  GATED,
  async () => {
    const gate = createGate();
    const store = storeGatingCommitOf(createMemoryWorldBossStore(), AOI_ATTACK_ID, gate);
    const { dependencies, runId } = await startedExperiment(
      E5_SIMULTANEOUS_AND_RESEND.procedure.initialHp,
      { store },
    );
    armHold(dependencies, runId, HOLD_AOI_REQUEST);
    armHold(dependencies, runId, HOLD_REN_REQUEST);
    await pressAttack(dependencies, runId, AOI_ATTACK);
    await pressAttack(dependencies, runId, REN_ATTACK);

    const releasing = releaseAttacks(dependencies, runId, [AOI_ATTACK_ID, REN_ATTACK_ID]);
    const renConfirmed = await dependencies.observations.whenRecorded(
      runId,
      (event) => event.point === "confirmed" && event.attackId === REN_ATTACK_ID,
      dependencies.experimentRig.observationWaitLimitMs,
    );
    assert.equal(renConfirmed?.outcome.status, "observed");
    gate.open();
    const release = await releasing;

    assert.equal(release.status, "released");
    assert.deepEqual(
      release.deliveries.map((delivery) => [
        delivery.attackId,
        delivery.response.status === "confirmed" && delivery.response.result.outcome,
      ]),
      [
        [AOI_ATTACK_ID, "rejectedAfterDefeat"],
        [REN_ATTACK_ID, "hitConfirmed"],
      ],
    );
    const log = dependencies.observations.read(runId);
    assert.deepEqual(
      log.map((event) => [event.point, event.attackId]),
      [
        ["pressed", AOI_ATTACK_ID],
        ["held", AOI_ATTACK_ID],
        ["pressed", REN_ATTACK_ID],
        ["held", REN_ATTACK_ID],
        ["released", AOI_ATTACK_ID],
        ["released", REN_ATTACK_ID],
        ["accepted", AOI_ATTACK_ID],
        ["accepted", REN_ATTACK_ID],
        ["confirmed", REN_ATTACK_ID],
        ["confirmed", AOI_ATTACK_ID],
      ],
    );
    assertMatchesExpectation(
      E5_SIMULTANEOUS_AND_RESEND,
      await storedSnapshot(dependencies, runId),
      log,
    );
    assert.deepEqual(dependencies.experimentRig.executedStepsOf(runId).at(-1), {
      action: "releaseTogether",
      attackIds: [AOI_ATTACK_ID, REN_ATTACK_ID],
    });
  },
);

test("規則に反する操作は、手順の契約と同じ理由で拒否し、観測も手順も残さない", async () => {
  const { dependencies, runId } = await startedExperiment(3);
  await pressAttack(dependencies, runId, REN_ATTACK);
  armHold(dependencies, runId, HOLD_AOI_REQUEST);
  const before = readExperimentRecord(dependencies, runId);

  const refusals = [
    armHold(dependencies, runId, HOLD_REN_REQUEST),
    armHold(dependencies, runId, HOLD_AOI_REQUEST),
    await releaseAttacks(dependencies, runId, [AOI_ATTACK_ID]),
    await releaseAttacks(dependencies, runId, [REN_ATTACK_ID]),
    await releaseAttacks(dependencies, runId, ["attack-unknown"]),
    await releaseAttacks(dependencies, runId, []),
    await pressAttack(dependencies, runId, { ...REN_ATTACK, playerId: "aoi" }),
    await resendDecisiveAttack(dependencies, runId),
  ];

  assert.deepEqual(refusals, [
    { status: "refused", problems: [`押下より後には保留を仕掛けられません: ${REN_ATTACK_ID}`] },
    { status: "refused", problems: [`すでに保留を仕掛けています: ${AOI_ATTACK_ID}`] },
    {
      status: "refused",
      problems: [`保留中で押下済みの攻撃だけを解放できます: ${AOI_ATTACK_ID}`],
    },
    {
      status: "refused",
      problems: [`保留中で押下済みの攻撃だけを解放できます: ${REN_ATTACK_ID}`],
    },
    { status: "refused", problems: ["保留中で押下済みの攻撃だけを解放できます: attack-unknown"] },
    { status: "refused", problems: ["解放する攻撃がありません"] },
    { status: "refused", problems: [`再送は同じプレイヤーの攻撃に限ります: ${REN_ATTACK_ID}`] },
    { status: "refused", problems: ["決定打がまだ確定していないため、再送できません"] },
  ]);
  assert.deepEqual(readExperimentRecord(dependencies, runId), before);
  assert.equal((await storedSnapshot(dependencies, runId)).boss.confirmedHp, 2);
});

test("同時解放に同じ攻撃を重ねたり、解放済みの攻撃をもう一度解放したりはできない", async () => {
  const { dependencies, runId } = await startedExperiment(3);
  armHold(dependencies, runId, HOLD_AOI_REQUEST);
  await pressAttack(dependencies, runId, AOI_ATTACK);

  const doubled = await releaseAttacks(dependencies, runId, [AOI_ATTACK_ID, AOI_ATTACK_ID]);
  const released = await releaseAttacks(dependencies, runId, [AOI_ATTACK_ID]);
  const again = await releaseAttacks(dependencies, runId, [AOI_ATTACK_ID]);

  assert.deepEqual(doubled, {
    status: "refused",
    problems: ["同時解放に同じ攻撃を重ねて指定できません"],
  });
  assert.equal(released.status, "released");
  assert.equal(again.status, "refused");
  assert.deepEqual(attackOrdersOf(dependencies.observations.read(runId)).confirmed, [
    AOI_ATTACK_ID,
  ]);
  assert.equal((await storedSnapshot(dependencies, runId)).boss.confirmedHp, 2);
});

test("知らない実行と終了した実行への操作は、どれも実行の状態を理由に断る", async () => {
  const { dependencies, runId } = await startedExperiment(3);
  armHold(dependencies, runId, HOLD_AOI_REQUEST);
  await pressAttack(dependencies, runId, AOI_ATTACK);
  await endRun(dependencies, runId);
  const before = readExperimentRecord(dependencies, runId);

  const onEnded = [
    armHold(dependencies, runId, HOLD_REN_REQUEST),
    await pressAttack(dependencies, runId, REN_ATTACK),
    await releaseAttacks(dependencies, runId, [AOI_ATTACK_ID]),
    await resendDecisiveAttack(dependencies, runId),
  ];
  const onUnknown = [
    armHold(dependencies, "run-unknown", HOLD_AOI_REQUEST),
    await pressAttack(dependencies, "run-unknown", AOI_ATTACK),
    await releaseAttacks(dependencies, "run-unknown", [AOI_ATTACK_ID]),
    await resendDecisiveAttack(dependencies, "run-unknown"),
    readExperimentRecord(dependencies, "run-unknown"),
  ];

  assert.deepEqual(
    onEnded.map((refusal) => refusal.status),
    ["runEnded", "runEnded", "runEnded", "runEnded"],
  );
  assert.deepEqual(
    onUnknown.map((refusal) => refusal.status),
    ["unknownRun", "unknownRun", "unknownRun", "unknownRun", "unknownRun"],
  );
  assert.deepEqual(readExperimentRecord(dependencies, runId), before);
  assert.equal(before.status === "read" && before.executedSteps.length, 2);
  assert.deepEqual(dependencies.observations.read("run-unknown"), []);
});

test("保存先に届かないとき、押下も解放も失敗を返し、確定の観測は失敗として残る", async () => {
  const { dependencies, runId } = await startedExperiment(1);
  const broken = { ...dependencies, store: UNREACHABLE_WORLD_BOSS_STORE };
  armHold(broken, runId, HOLD_AOI_REQUEST);

  const held = await pressAttack(broken, runId, AOI_ATTACK);
  const direct = await pressAttack(broken, runId, REN_ATTACK);
  const release = await releaseAttacks(broken, runId, [AOI_ATTACK_ID]);
  const resend = await resendDecisiveAttack(broken, runId);

  const unreachable = {
    status: "emulatorUnreachable",
    reason: UNREACHABLE_REASON,
    retryCommand: "pnpm emulator:start",
  };
  assert.equal(held.status, "held");
  assert.deepEqual(direct, unreachable);
  assert.deepEqual(release, {
    status: "released",
    deliveries: [{ attackId: AOI_ATTACK_ID, playerId: "aoi", response: unreachable }],
  });
  assert.deepEqual(resend, unreachable);
  const log = dependencies.observations.read(runId);
  assert.deepEqual(attackOrdersOf(log).confirmed, []);
  assert.deepEqual(
    log.filter((event) => event.point === "confirmed").map((event) => event.outcome.status),
    ["failed", "failed"],
  );
  assert.deepEqual(
    attackProgressesOf(log).map((progress) => progress.result),
    [null, null],
  );
  assert.deepEqual(await storedSnapshot(dependencies, runId), {
    boss: { confirmedHp: 1, stateVersion: 0, lastHit: null },
    attackResults: [],
  });
  assert.deepEqual(dependencies.experimentRig.executedStepsOf(runId).at(-1), {
    action: "release",
    attackId: AOI_ATTACK_ID,
  });
});

test("保留と手順の記憶は実行ごとに分かれる", async () => {
  const { dependencies, runId } = await startedExperiment(3);
  const second = await startedExperiment(3, dependencies);
  armHold(dependencies, runId, HOLD_AOI_REQUEST);

  const inFirst = await pressAttack(dependencies, runId, AOI_ATTACK);
  const inSecond = await pressAttack(dependencies, second.runId, AOI_ATTACK);

  assert.notEqual(runId, second.runId);
  assert.equal(inFirst.status, "held");
  assert.equal(inSecond.status, "confirmed");
  assert.deepEqual(dependencies.experimentRig.executedStepsOf(second.runId), [PRESS_AOI]);
  assert.deepEqual(dependencies.experimentRig.executedStepsOf(runId), [HOLD_AOI, PRESS_AOI]);
  assert.deepEqual(dependencies.experimentRig.executedStepsOf("run-unknown"), []);
});
