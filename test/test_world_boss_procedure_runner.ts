import assert from "node:assert/strict";
import { test } from "node:test";
import { attackProgressesOf } from "../src/domain/worldBoss/attackProgress.ts";
import {
  procedureRunResponseSchema,
  type ProcedureRunResponse,
} from "../src/domain/worldBoss/experimentControl.ts";
import type { ExperimentProcedure } from "../src/domain/worldBoss/experimentProcedure.ts";
import { attackOrdersOf } from "../src/domain/worldBoss/observationOrder.ts";
import {
  createExperimentRig,
  readExperimentRecord,
} from "../src/runner/worldBoss/experimentRig.ts";
import {
  awaitObservation,
  observeConfirmedState,
  runProcedure,
} from "../src/runner/worldBoss/procedureRunner.ts";
import { endRun } from "../src/runner/worldBoss/runManager.ts";
import {
  UNREACHABLE_REASON,
  UNREACHABLE_WORLD_BOSS_STORE,
} from "./unreachable_world_boss_store.ts";
import {
  HOLD_AOI,
  HOLD_REN,
  PRESS_AOI,
  PRESS_REN,
  assertMatchesExpectation,
  observedFactsOf,
  startedExperiment,
  storedSnapshot,
} from "./world_boss_experiment_harness.ts";
import {
  AOI_ATTACK_ID,
  E1_NORMAL,
  E2_LAST_HIT,
  E1_REFERENCE_SYNC_LOG,
  E2_REFERENCE_SYNC_LOG,
  E5_SIMULTANEOUS_AND_RESEND,
  REN_ATTACK_ID,
} from "./world_boss_fixtures.ts";

const SHORT_WAIT_LIMIT_MS = 1;

const completedReportsOf = (response: Awaited<ReturnType<typeof runProcedure>>) => {
  assert.equal(response.status, "completed", JSON.stringify(response));
  return response.reports;
};

const stoppedRunOf = (
  response: Awaited<ReturnType<typeof runProcedure>>,
): Extract<ProcedureRunResponse, { status: "stopped" }> => {
  assert.equal(response.status, "stopped", JSON.stringify(response));
  return response;
};

test("E2 の手順をそのまま流すと、固定の待機なしに期待どおりの確定状態・順序・観測記録になる", async () => {
  const { dependencies, runId } = await startedExperiment(E2_LAST_HIT.procedure.initialHp);

  const response = await runProcedure(dependencies, runId, E2_LAST_HIT.procedure);

  const reports = completedReportsOf(response);
  assert.deepEqual(
    reports.map((report) => report.step),
    E2_LAST_HIT.procedure.steps,
  );
  assert.deepEqual(
    reports.map((report) => report.result.status),
    [
      "holdArmed",
      "held",
      "confirmed",
      "observationRecorded",
      "released",
      "observationRecorded",
      "confirmedStateRead",
    ],
  );
  const confirmed = await storedSnapshot(dependencies, runId);
  const log = dependencies.observations.read(runId);
  assertMatchesExpectation(E2_LAST_HIT, confirmed, log);
  assert.deepEqual(attackOrdersOf(log), {
    pressed: [AOI_ATTACK_ID, REN_ATTACK_ID],
    accepted: [REN_ATTACK_ID, AOI_ATTACK_ID],
    confirmed: [REN_ATTACK_ID, AOI_ATTACK_ID],
  });
  assert.equal(confirmed.boss.lastHit?.winnerPlayerId, "ren");
  assert.deepEqual(observedFactsOf(log), observedFactsOf(E2_REFERENCE_SYNC_LOG));
  assert.deepEqual(reports.at(-1)?.result, { status: "confirmedStateRead", confirmed });
  assert.equal(procedureRunResponseSchema.safeParse(response).success, true);
});

test("実行した手順は実行ごとに読み出せ、別の実行にそのまま流すと同じ結果になる", async () => {
  const first = await startedExperiment(E2_LAST_HIT.procedure.initialHp);
  await runProcedure(first.dependencies, first.runId, E2_LAST_HIT.procedure);
  const record = readExperimentRecord(first.dependencies, first.runId);
  assert.equal(record.status, "read");
  const replayed: ExperimentProcedure = {
    initialHp: record.run.initialHp,
    steps: record.executedSteps,
  };
  const second = await startedExperiment(replayed.initialHp);

  completedReportsOf(await runProcedure(second.dependencies, second.runId, replayed));

  assert.deepEqual(replayed, E2_LAST_HIT.procedure);
  assert.deepEqual(
    observedFactsOf(second.dependencies.observations.read(second.runId)),
    observedFactsOf(record.observations),
  );
  assert.deepEqual(
    await storedSnapshot(second.dependencies, second.runId),
    await storedSnapshot(first.dependencies, first.runId),
  );
});

test("E1 の手順は確定まで進み、端末表示の更新で両方の端末が確定状態を読み直す", async () => {
  const { dependencies, runId } = await startedExperiment(E1_NORMAL.procedure.initialHp);

  const reports = completedReportsOf(await runProcedure(dependencies, runId, E1_NORMAL.procedure));

  assert.deepEqual(
    reports.map((report) => report.result.status),
    ["confirmed", "observationRecorded", "terminalsRefreshed", "confirmedStateRead"],
  );
  const log = dependencies.observations.read(runId);
  assertMatchesExpectation(E1_NORMAL, await storedSnapshot(dependencies, runId), log);
  assert.deepEqual(observedFactsOf(log), observedFactsOf(E1_REFERENCE_SYNC_LOG));
  assert.deepEqual(dependencies.experimentRig.executedStepsOf(runId), E1_NORMAL.procedure.steps);
});

test("E5 の手順は、同時解放のあと決定打を再送しても勝者が 1 人のままで、新しい確定を作らない", async () => {
  const { dependencies, runId } = await startedExperiment(
    E5_SIMULTANEOUS_AND_RESEND.procedure.initialHp,
  );

  const reports = completedReportsOf(
    await runProcedure(dependencies, runId, E5_SIMULTANEOUS_AND_RESEND.procedure),
  );

  const confirmed = await storedSnapshot(dependencies, runId);
  const log = dependencies.observations.read(runId);
  assertMatchesExpectation(E5_SIMULTANEOUS_AND_RESEND, confirmed, log);
  const decisive = confirmed.attackResults.find((result) => result.outcome === "hitConfirmed");
  assert.deepEqual(reports.find((report) => report.step.action === "resendDecisive")?.result, {
    status: "confirmed",
    result: decisive,
    newlyConfirmed: false,
  });
  assert.equal(confirmed.attackResults.length, 2);
  const winner = attackProgressesOf(log).find(
    (progress) => progress.attackId === decisive?.attackId,
  );
  assert.deepEqual(
    winner?.stages.map((stage) => stage.point),
    ["pressed", "held", "released", "accepted", "confirmed", "pressed", "accepted", "confirmed"],
  );
});

test("保留したまま確定を待つ手順は、上限で時間切れになり、どの観測を待っていたかを添えて止まる", async () => {
  const { dependencies, runId } = await startedExperiment(1, {
    experimentRig: createExperimentRig(SHORT_WAIT_LIMIT_MS),
  });

  const stopped = stoppedRunOf(
    await runProcedure(dependencies, runId, {
      initialHp: 1,
      steps: [
        HOLD_AOI,
        PRESS_AOI,
        { action: "awaitObservation", attackId: AOI_ATTACK_ID, point: "confirmed" },
        { action: "observe" },
      ],
    }),
  );

  assert.deepEqual(
    stopped.reports.map((report) => report.result.status),
    ["holdArmed", "held", "awaitTimedOut"],
  );
  assert.match(
    stopped.reason,
    new RegExp(`観測を待つ.*${runId}.*${AOI_ATTACK_ID}.*確定.*${SHORT_WAIT_LIMIT_MS} ミリ秒`),
  );
  assert.deepEqual((await storedSnapshot(dependencies, runId)).attackResults, []);
  assert.deepEqual(
    dependencies.observations.read(runId).map((event) => event.point),
    ["pressed", "held", "terminalReflected"],
  );
});

test("時間切れは仮の時計でも起き、上限の手前では待ち続ける", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { dependencies, runId } = await startedExperiment(3);
  await runProcedure(dependencies, runId, { initialHp: 3, steps: [HOLD_AOI, PRESS_AOI] });
  const limitMs = dependencies.experimentRig.observationWaitLimitMs;

  const waiting = awaitObservation(dependencies, runId, {
    action: "awaitObservation",
    attackId: AOI_ATTACK_ID,
    point: "accepted",
  });
  context.mock.timers.tick(limitMs);

  const result = await waiting;
  assert.equal(result.status, "awaitTimedOut");
  assert.match(JSON.stringify(result), new RegExp(`受付.*${limitMs} ミリ秒`));
});

test("保存先に届かないと、押下の手順で止まり、後の手順は実行せず、成功も勝者も作らない", async () => {
  const { dependencies, runId } = await startedExperiment(E2_LAST_HIT.procedure.initialHp);
  const broken = { ...dependencies, store: UNREACHABLE_WORLD_BOSS_STORE };

  const stopped = stoppedRunOf(await runProcedure(broken, runId, E2_LAST_HIT.procedure));

  assert.deepEqual(
    stopped.reports.map((report) => report.result.status),
    ["holdArmed", "held", "emulatorUnreachable"],
  );
  assert.match(
    stopped.reason,
    new RegExp(`押下.*AWS Emulator に接続できません.*${UNREACHABLE_REASON}`),
  );
  const log = dependencies.observations.read(runId);
  assert.deepEqual(attackOrdersOf(log).confirmed, []);
  assert.deepEqual(
    log.map((event) => [event.point, event.outcome.status]),
    [
      ["pressed", "observed"],
      ["held", "observed"],
      ["terminalReflected", "observed"],
      ["pressed", "observed"],
      ["accepted", "observed"],
      ["confirmed", "failed"],
      ["terminalReflected", "observed"],
    ],
  );
  assert.equal((await storedSnapshot(dependencies, runId)).boss.lastHit, null);
  assert.deepEqual(broken.experimentRig.executedStepsOf(runId), [HOLD_AOI, PRESS_AOI, PRESS_REN]);
});

test("確定に失敗した攻撃の確定を待つと、時間切れを待たずに失敗として止まる", async () => {
  const { dependencies, runId } = await startedExperiment(1);
  const broken = { ...dependencies, store: UNREACHABLE_WORLD_BOSS_STORE };
  await runProcedure(broken, runId, { initialHp: 1, steps: [PRESS_AOI] });

  const result = await awaitObservation(dependencies, runId, {
    action: "awaitObservation",
    attackId: AOI_ATTACK_ID,
    point: "confirmed",
  });

  assert.equal(result.status, "failed");
  assert.match(JSON.stringify(result), new RegExp(`${AOI_ATTACK_ID}.*確定.*失敗.*接続できません`));
});

test("確定状態の読出しに失敗すると、失敗の観測を残し、読めた形の結果を返さない", async () => {
  const { dependencies, runId } = await startedExperiment(1);
  const broken = { ...dependencies, store: UNREACHABLE_WORLD_BOSS_STORE };

  const result = await observeConfirmedState(broken, runId);

  assert.equal(result.status, "emulatorUnreachable");
  assert.equal("confirmed" in result, false);
  assert.deepEqual(
    dependencies.observations
      .read(runId)
      .map((event) => [event.point, event.source, event.outcome]),
    [
      [
        "confirmedStateRead",
        "experimentRig",
        { status: "failed", reason: `AWS Emulator に接続できません: ${UNREACHABLE_REASON}` },
      ],
    ],
  );
});

test("規則に反する手順と、初期HP の違う手順は、一つも実行せずに拒否する", async () => {
  const { dependencies, runId } = await startedExperiment(1);
  await runProcedure(dependencies, runId, { initialHp: 1, steps: [PRESS_REN] });
  const before = readExperimentRecord(dependencies, runId);

  const holdAfterPress = await runProcedure(dependencies, runId, {
    initialHp: 1,
    steps: [PRESS_AOI, HOLD_REN],
  });
  const otherInitialHp = await runProcedure(dependencies, runId, {
    initialHp: 3,
    steps: [PRESS_AOI],
  });

  assert.deepEqual(holdAfterPress, {
    status: "refused",
    problems: [`押下より後には保留を仕掛けられません: ${REN_ATTACK_ID}`],
  });
  assert.equal(otherInitialHp.status, "refused");
  assert.match(JSON.stringify(otherInitialHp), new RegExp(`初期HP 3.*${runId}.*初期HP 1`));
  assert.deepEqual(readExperimentRecord(dependencies, runId), before);
});

test("決定打が無いうちの再送は、その手順で止まる", async () => {
  const { dependencies, runId } = await startedExperiment(3);

  const stopped = stoppedRunOf(
    await runProcedure(dependencies, runId, {
      initialHp: 3,
      steps: [PRESS_AOI, { action: "resendDecisive" }, PRESS_REN],
    }),
  );

  assert.match(stopped.reason, /決定打の再送.*まだ確定していない/);
  assert.equal(stopped.reports.length, 2);
  assert.equal((await storedSnapshot(dependencies, runId)).boss.confirmedHp, 2);
});

test("知らない実行と終了した実行では、手順を実行しない", async () => {
  const { dependencies, runId } = await startedExperiment(1);
  await endRun(dependencies, runId);

  const onEnded = await runProcedure(dependencies, runId, E2_LAST_HIT.procedure);
  const onUnknown = await runProcedure(dependencies, "run-unknown", E2_LAST_HIT.procedure);
  const observed = await observeConfirmedState(dependencies, runId);

  assert.equal(onEnded.status, "runEnded");
  assert.deepEqual(onUnknown, { status: "unknownRun", runId: "run-unknown" });
  assert.equal(observed.status, "runEnded");
  assert.deepEqual(dependencies.experimentRig.executedStepsOf(runId), []);
  assert.deepEqual(dependencies.observations.read(runId), []);
});
