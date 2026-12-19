import assert from "node:assert/strict";
import type { Hono } from "hono";
import { test } from "node:test";
import type { RunId } from "../src/domain/worldBoss/attack.ts";
import { attackProgressesOf } from "../src/domain/worldBoss/attackProgress.ts";
import type { ReferenceConfiguration } from "../src/domain/worldBoss/experimentExpectation.ts";
import {
  experimentPathOf,
  experimentRecordResponseSchema,
  pressAttackResponseSchema,
  pressesPathOf,
  procedurePathOf,
  procedureRunResponseSchema,
  workerControlResponseSchema,
  workerPathOf,
  workerResumePathOf,
  workerStatusResponseSchema,
  workerStopPathOf,
  type WorkerControlResponse,
  type WorkerStatusResponse,
} from "../src/domain/worldBoss/experimentControl.ts";
import { REFERENCE_CONFIGURATIONS } from "../src/domain/worldBoss/referenceConfigurations.ts";
import { WORLD_BOSS_RUNS_PATH, startRunResponseSchema } from "../src/domain/worldBoss/run.ts";
import { createRunnerApp } from "../src/runner/app.ts";
import { createMemoryPrivateNetwork } from "./memory_private_network.ts";
import { createExperimentRig } from "../src/runner/worldBoss/experimentRig.ts";
import { awaitObservation, runProcedure } from "../src/runner/worldBoss/procedureRunner.ts";
import type { WorldBossDependencies } from "../src/runner/worldBoss/runManager.ts";
import { WORKER_NOT_APPLICABLE_REASON } from "../src/domain/worldBoss/stepApplicability.ts";
import { createMemoryGateway } from "./memory_gateway.ts";
import {
  endRunOf,
  postJson,
  readObservationLog,
  readSnapshot,
} from "./world_boss_attack_harness.ts";
import {
  AOI_ATTACK,
  assertMatchesExpectation,
  observedFactsOf,
  startedExperiment,
  storedSnapshot,
} from "./world_boss_experiment_harness.ts";
import {
  AOI_ATTACK_ID,
  E1_NORMAL,
  E3_AOI_DISPLAY_WHILE_STOPPED,
  E3_CONFIRMED_WHILE_STOPPED,
  E3_REFERENCE_ASYNC_LOG,
  E3_REFERENCE_ASYNC_STEP_STATUSES,
  E3_REFERENCE_SYNC_LOG,
  E3_REFERENCE_SYNC_STEP_STATUSES,
  E3_WORKER_STOPPED,
} from "./world_boss_fixtures.ts";
import { FIXED_NOW, worldBossDependencies } from "./world_boss_run_harness.ts";
import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";

const SHORT_WAIT_LIMIT_MS = 1;
const CONFIRMATION_WAIT_LIMIT_MS = 1000;
const E3_INITIAL_HP = E3_WORKER_STOPPED.procedure.initialHp;

const workerApp = (dependencies: WorldBossDependencies = worldBossDependencies()): Hono =>
  createRunnerApp({
    privateNetwork: createMemoryPrivateNetwork(),
    backend: LOCAL_EMULATOR_BACKEND,
    checkEmulatorHealth: async () => ({ reachable: true }),
    gateway: createMemoryGateway(),
    now: () => new Date(FIXED_NOW),
    worldBoss: dependencies,
  });

const startedRunIdWith = async (
  app: Hono,
  reference: ReferenceConfiguration,
  initialHp = E3_INITIAL_HP,
): Promise<RunId> => {
  const body = JSON.stringify({ initialHp, configuration: REFERENCE_CONFIGURATIONS[reference] });
  const started = startRunResponseSchema.parse(
    await (await postJson(app, WORLD_BOSS_RUNS_PATH, body)).json(),
  );
  assert.equal(started.status, "started", JSON.stringify(started));
  return started.run.runId;
};

const okJson = async (response: Response): Promise<unknown> => {
  assert.equal(response.status, 200);
  return response.json();
};

const controlWorker = async (app: Hono, path: string): Promise<WorkerControlResponse> =>
  workerControlResponseSchema.parse(await okJson(await postJson(app, path)));

const workerStatusOf = async (app: Hono, runId: RunId): Promise<WorkerStatusResponse> =>
  workerStatusResponseSchema.parse(await okJson(await app.request(workerPathOf(runId))));

const pressAoi = async (app: Hono, runId: RunId) =>
  pressAttackResponseSchema.parse(
    await okJson(await postJson(app, pressesPathOf(runId), JSON.stringify(AOI_ATTACK))),
  );

const runE3Procedure = async (app: Hono, runId: RunId) =>
  procedureRunResponseSchema.parse(
    await okJson(
      await postJson(app, procedurePathOf(runId), JSON.stringify(E3_WORKER_STOPPED.procedure)),
    ),
  );

const E3_ASYNC_FACTS = observedFactsOf(E3_REFERENCE_ASYNC_LOG);
const E3_SYNC_FACTS = observedFactsOf(E3_REFERENCE_SYNC_LOG);

test("API: E3 — 停止中の攻撃は受付済みで DB は HP3 のまま、再開すると同じ攻撃ID で HP2 になる", async () => {
  const dependencies = worldBossDependencies();
  const app = workerApp(dependencies);
  const runId = await startedRunIdWith(app, "referenceAsync");

  const stopped = await controlWorker(app, workerStopPathOf(runId));
  const statusWhileStopped = await workerStatusOf(app, runId);
  const pressed = await pressAoi(app, runId);
  const confirmedWhileStopped = await readSnapshot(app, runId);
  const logWhileStopped = await readObservationLog(app, runId);
  const resumed = await controlWorker(app, workerResumePathOf(runId));
  const confirmation = await dependencies.observations.whenRecorded(
    runId,
    (event) => event.point === "confirmed" && event.attackId === AOI_ATTACK_ID,
    CONFIRMATION_WAIT_LIMIT_MS,
  );

  assert.deepEqual(stopped, { status: "workerStopped" });
  assert.deepEqual(statusWhileStopped, { status: "read", state: "stopped", lastTrouble: null });
  assert.equal(pressed.status, "accepted");
  assert.equal(pressed.status === "accepted" && pressed.attackId, AOI_ATTACK_ID);
  assert.deepEqual(confirmedWhileStopped, E3_CONFIRMED_WHILE_STOPPED);
  assert.deepEqual(
    logWhileStopped.map((event) => [event.point, event.source]),
    [
      ["workerStopped", "experimentRig"],
      ["pressed", "terminal"],
      ["accepted", "reception"],
      ["enqueued", "sqs"],
      ["terminalReflected", "terminal"],
    ],
  );
  assert.deepEqual(logWhileStopped.at(-1)?.outcome, {
    status: "observed",
    response: E3_AOI_DISPLAY_WHILE_STOPPED,
  });
  assert.deepEqual(resumed, { status: "workerResumed" });
  assert.deepEqual([confirmation?.source, confirmation?.outcome.status], ["database", "observed"]);
  const confirmed = await readSnapshot(app, runId);
  assert.deepEqual(
    confirmed.attackResults.map((result) => [result.attackId, result.confirmedHp]),
    [[AOI_ATTACK_ID, 2]],
  );
  assertMatchesExpectation(
    E3_WORKER_STOPPED,
    confirmed,
    await readObservationLog(app, runId),
    "referenceAsync",
  );
  assert.deepEqual(await workerStatusOf(app, runId), {
    status: "read",
    state: "running",
    lastTrouble: null,
  });
  await endRunOf(app, runId);
});

test("API: E3 の手順を参照の非同期構成に流すと、固定の待機なしに、期待どおりの結果と観測記録になる", async () => {
  const app = workerApp();
  const runId = await startedRunIdWith(app, "referenceAsync");

  const response = await runE3Procedure(app, runId);

  assert.equal(response.status, "completed", JSON.stringify(response));
  assert.deepEqual(
    response.reports.map((report) => report.result.status),
    E3_REFERENCE_ASYNC_STEP_STATUSES,
  );
  const [, , whileStopped] = response.reports;
  assert.deepEqual(whileStopped?.result, {
    status: "confirmedStateRead",
    confirmed: E3_CONFIRMED_WHILE_STOPPED,
  });
  const log = await readObservationLog(app, runId);
  assert.deepEqual(observedFactsOf(log), E3_ASYNC_FACTS);
  assertMatchesExpectation(
    E3_WORKER_STOPPED,
    await readSnapshot(app, runId),
    log,
    "referenceAsync",
  );
  await endRunOf(app, runId);
});

test("API: E3 の手順を参照の同期構成に流すと、停止と再開は適用不能で、観測にも残らない", async () => {
  const app = workerApp();
  const runId = await startedRunIdWith(app, "referenceSync");

  const response = await runE3Procedure(app, runId);

  assert.equal(response.status, "completed", JSON.stringify(response));
  assert.deepEqual(
    response.reports.map((report) => report.result.status),
    E3_REFERENCE_SYNC_STEP_STATUSES,
  );
  assert.deepEqual(response.reports[0]?.result, {
    status: "notApplicable",
    reason: WORKER_NOT_APPLICABLE_REASON,
  });
  const log = await readObservationLog(app, runId);
  assert.deepEqual(observedFactsOf(log), E3_SYNC_FACTS);
  assertMatchesExpectation(E3_WORKER_STOPPED, await readSnapshot(app, runId), log);
});

test("API: 同期構成の実行では、停止・再開・状態の読出しのどれも適用不能と理由を返し、何も変えない", async () => {
  const app = workerApp();
  const runId = await startedRunIdWith(app, "referenceSync");
  const notApplicable = { status: "notApplicable", reason: WORKER_NOT_APPLICABLE_REASON };

  const stopped = await controlWorker(app, workerStopPathOf(runId));
  const status = await workerStatusOf(app, runId);
  const pressed = await pressAoi(app, runId);
  const resumed = await controlWorker(app, workerResumePathOf(runId));

  assert.deepEqual([stopped, status, resumed], [notApplicable, notApplicable, notApplicable]);
  assert.match(WORKER_NOT_APPLICABLE_REASON, /同期の構成.*適用できません/);
  assert.equal(pressed.status, "confirmed");
  assert.deepEqual(
    (await readObservationLog(app, runId)).map((event) => event.point),
    ["pressed", "accepted", "confirmed", "terminalReflected"],
  );
  assert.equal((await readSnapshot(app, runId)).boss.confirmedHp, 2);
});

test("API: 実行した手順には停止と再開も残り、別の構成にそのまま流し直せる", async () => {
  const app = workerApp();
  const asyncRunId = await startedRunIdWith(app, "referenceAsync");
  const syncRunId = await startedRunIdWith(app, "referenceSync");
  await runE3Procedure(app, asyncRunId);

  const record = experimentRecordResponseSchema.parse(
    await okJson(await app.request(experimentPathOf(asyncRunId))),
  );
  const replayed = await postJson(
    app,
    procedurePathOf(syncRunId),
    JSON.stringify({ initialHp: record.run.initialHp, steps: record.executedSteps }),
  );

  assert.deepEqual(record.executedSteps, E3_WORKER_STOPPED.procedure.steps);
  assert.equal(procedureRunResponseSchema.parse(await okJson(replayed)).status, "completed");
  assert.deepEqual(
    attackProgressesOf(record.observations).map((progress) =>
      progress.stages.map((stage) => [stage.point, stage.source]),
    ),
    [
      [
        ["pressed", "terminal"],
        ["accepted", "reception"],
        ["enqueued", "sqs"],
        ["confirmed", "database"],
      ],
    ],
  );
  await endRunOf(app, asyncRunId);
});

test("API: 停止中の停止と、停止していないときの再開は 409 で拒否し、観測を足さない", async () => {
  const app = workerApp();
  const runId = await startedRunIdWith(app, "referenceAsync");

  const resumeBeforeStop = await postJson(app, workerResumePathOf(runId));
  await controlWorker(app, workerStopPathOf(runId));
  const stopAgain = await postJson(app, workerStopPathOf(runId));

  assert.equal(resumeBeforeStop.status, 409);
  assert.match(
    JSON.stringify(await resumeBeforeStop.json()),
    /停止していない集計ワーカーは再開できません/,
  );
  assert.equal(stopAgain.status, 409);
  assert.match(JSON.stringify(await stopAgain.json()), /集計ワーカーはすでに停止しています/);
  assert.deepEqual(
    (await readObservationLog(app, runId)).map((event) => event.point),
    ["workerStopped"],
  );
  assert.equal((await workerStatusOf(app, runId)).status, "read");
  await endRunOf(app, runId);
});

test("API: 知らない実行は 404、終了した実行は 409 で、集計ワーカーの操作と読出しを拒否する", async () => {
  const app = workerApp();
  const runId = await startedRunIdWith(app, "referenceAsync");
  await endRunOf(app, runId);
  const pathsOf = (targetRunId: RunId): [string, boolean][] => [
    [workerPathOf(targetRunId), false],
    [workerStopPathOf(targetRunId), true],
    [workerResumePathOf(targetRunId), true],
  ];
  const statusOf = async ([path, posts]: [string, boolean]): Promise<number> =>
    (posts ? await postJson(app, path) : await app.request(path)).status;

  assert.deepEqual(await Promise.all(pathsOf("missing").map(statusOf)), [404, 404, 404]);
  assert.deepEqual(await Promise.all(pathsOf(runId).map(statusOf)), [409, 409, 409]);
});

test("非同期の E1 は、押下の応答が受付済みで、確定は集計ワーカーが行い、受付と確定が分かれる", async () => {
  const { dependencies, runId } = await startedExperiment(
    E1_NORMAL.procedure.initialHp,
    {},
    "referenceAsync",
  );

  const response = await runProcedure(dependencies, runId, E1_NORMAL.procedure);

  assert.equal(response.status, "completed", JSON.stringify(response));
  assert.deepEqual(
    response.reports.map((report) => report.result.status),
    ["accepted", "observationRecorded", "terminalsRefreshed", "confirmedStateRead"],
  );
  const log = dependencies.observations.read(runId);
  assertMatchesExpectation(
    E1_NORMAL,
    await storedSnapshot(dependencies, runId),
    log,
    "referenceAsync",
  );
  // 受付済みを端末が見せるのと、集計ワーカーの確定のどちらが先かは決まらないので、端末反映は別に確かめる
  assert.deepEqual(
    log
      .filter((event) => event.point !== "terminalReflected")
      .map((event) => [event.point, event.source]),
    [
      ["pressed", "terminal"],
      ["accepted", "reception"],
      ["enqueued", "sqs"],
      ["confirmed", "database"],
      ["confirmedStateRead", "database"],
    ],
  );
  assert.deepEqual(
    log.flatMap((event) =>
      event.point === "terminalReflected" && event.outcome.status === "observed"
        ? [
            [
              event.outcome.response.playerId,
              event.outcome.response.displayedHp,
              event.outcome.response.attacks.map((attack) => attack.status),
            ],
          ]
        : [],
    ),
    [
      ["aoi", 3, ["accepted"]],
      ["aoi", 2, ["hitConfirmed"]],
      ["ren", 2, []],
    ],
  );
});

test("止めたまま確定を待つと、上限で時間切れになり、確定状態は変わらない", async () => {
  const { dependencies, runId } = await startedExperiment(
    E3_INITIAL_HP,
    { experimentRig: createExperimentRig(SHORT_WAIT_LIMIT_MS) },
    "referenceAsync",
  );
  const [stop, press] = E3_WORKER_STOPPED.procedure.steps;
  assert.ok(stop && press);
  await runProcedure(dependencies, runId, { initialHp: E3_INITIAL_HP, steps: [stop, press] });

  const waited = await awaitObservation(dependencies, runId, {
    action: "awaitObservation",
    attackId: AOI_ATTACK_ID,
    point: "confirmed",
  });

  assert.equal(waited.status, "awaitTimedOut");
  assert.deepEqual(await storedSnapshot(dependencies, runId), E3_CONFIRMED_WHILE_STOPPED);
});

test("初回の集計再開は停止・送信した実行でだけ可能で、攻撃を再送しない", async () => {
  const app = workerApp();
  const runId = await startedRunIdWith(app, "referenceAsync", 1);
  const steps = E3_WORKER_STOPPED.procedure.steps;
  const split = steps.findIndex((step) => step.action === "resumeWorker");
  const post = (continuation: boolean) =>
    postJson(
      app,
      procedurePathOf(runId),
      JSON.stringify({
        initialHp: 1,
        continuation,
        steps: continuation ? steps.slice(split) : steps.slice(0, split),
      }),
    );
  try {
    assert.equal((await post(true)).status, 409);
    assert.equal((await post(false)).status, 200);
    assert.equal((await readSnapshot(app, runId)).boss.confirmedHp, 1);
    const result = procedureRunResponseSchema.parse(await okJson(await post(true)));
    assert.equal(result.status, "completed");
    assert.equal((await readSnapshot(app, runId)).boss.lastHit?.decisiveAttackId, AOI_ATTACK_ID);
    assert.equal((await post(true)).status, 409);
    const log = await readObservationLog(app, runId);
    assert.equal(log.filter((event) => event.point === "enqueued").length, 1);
  } finally {
    await endRunOf(app, runId);
  }
});
