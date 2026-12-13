import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { test } from "node:test";
import type { RunId } from "../../src/domain/worldBoss/attack.ts";
import { REFERENCE_ASYNC_CONFIGURATION } from "../../src/domain/worldBoss/referenceConfigurations.ts";
import { attackQueueNameOf } from "../../src/domain/worldBoss/storageBinding.ts";
import { checkEmulatorHealth } from "../../src/emulator/health.ts";
import { emulatorFiles } from "../../src/emulator/location.ts";
import { ATTACK_QUEUE_VISIBILITY_TIMEOUT_SECONDS } from "../../src/runner/worldBoss/asyncPath.ts";
import { createEmulatorWorldBossStore } from "../../src/runner/worldBoss/emulatorWorldBossStore.ts";
import { createExperimentRig } from "../../src/runner/worldBoss/experimentRig.ts";
import { createObservationRecorder } from "../../src/runner/worldBoss/observationRecorder.ts";
import { runProcedure } from "../../src/runner/worldBoss/procedureRunner.ts";
import {
  endRun,
  startRun,
  type WorldBossDependencies,
} from "../../src/runner/worldBoss/runManager.ts";
import { createWorldBossRunRegistry } from "../../src/runner/worldBoss/runRegistry.ts";
import type { WorldBossStore } from "../../src/runner/worldBoss/worldBossStore.ts";
import {
  assertMatchesExpectation,
  observedFactsOf,
  PRESS_AOI,
  storedSnapshot,
} from "../world_boss_experiment_harness.ts";
import {
  AOI_ATTACK_ID,
  E1_NORMAL,
  E3_CONFIRMED_WHILE_STOPPED,
  E3_REFERENCE_ASYNC_LOG,
  E3_REFERENCE_ASYNC_STEP_STATUSES,
  E3_WORKER_STOPPED,
} from "../world_boss_fixtures.ts";
import { emulatorAsyncPath, emulatorGateway } from "./emulator_async_path.ts";
import { LOCAL_EMULATOR_BACKEND } from "../../src/runner/awsBackend.ts";

const E3_ROUNDS = 5;
const ASYNC_E1_ROUNDS = 10;
const MILLISECONDS_PER_SECOND = 1000;
// 再配信は可視性タイムアウトのあとに来るので、その倍までは待つ
const REDELIVERY_WAIT_LIMIT_MS =
  ATTACK_QUEUE_VISIBILITY_TIMEOUT_SECONDS * MILLISECONDS_PER_SECOND * 2;

const files = emulatorFiles(path.resolve(import.meta.dirname, "..", ".."));
const checkHealth = () => checkEmulatorHealth(files.caCertificatePath);

const emulatorDependencies = (
  overrides: Partial<WorldBossDependencies> = {},
): WorldBossDependencies => ({
  backend: LOCAL_EMULATOR_BACKEND,
  checkEmulatorHealth: checkHealth,
  store: createEmulatorWorldBossStore({ files, checkHealth }),
  registry: createWorldBossRunRegistry(),
  observations: createObservationRecorder(),
  experimentRig: createExperimentRig(),
  asyncPath: emulatorAsyncPath(),
  issueRunId: () => `async-${randomUUID()}`,
  now: () => new Date(),
  ...overrides,
});

const queueUrlOf = async (runId: RunId): Promise<string> =>
  (
    await emulatorGateway().ensureQueue(attackQueueNameOf(runId), {
      visibilityTimeoutSeconds: ATTACK_QUEUE_VISIBILITY_TIMEOUT_SECONDS,
    })
  ).queueUrl;

// 成否にかかわらず実行を終了して、共用のエミュレーターに項目もキューも残さない
const withAsyncRun = async <Result>(
  dependencies: WorldBossDependencies,
  initialHp: number,
  body: (runId: RunId) => Promise<Result>,
): Promise<Result> => {
  const started = await startRun(dependencies, {
    initialHp,
    configuration: REFERENCE_ASYNC_CONFIGURATION,
  });
  assert.equal(started.status, "started", JSON.stringify(started));
  const { runId } = started.run;
  const queueUrl = await queueUrlOf(runId);
  try {
    return await body(runId);
  } finally {
    assert.equal((await endRun(dependencies, runId)).status, "ended");
    await assert.rejects(emulatorGateway().sendMessage(queueUrl, "after-end"));
  }
};

const roundsOf = (count: number): number[] =>
  Array.from({ length: count }, (unused, round) => round);

const E3_EXPECTED_FACTS = observedFactsOf(E3_REFERENCE_ASYNC_LOG);

test("AWS Emulator: E3 の手順を繰り返し流すと、毎回、停止中は受付済み・HP3 で、再開後に同じ攻撃ID で HP2 になる", async () => {
  const dependencies = emulatorDependencies();
  const { procedure } = E3_WORKER_STOPPED;

  for (const round of roundsOf(E3_ROUNDS)) {
    await withAsyncRun(dependencies, procedure.initialHp, async (runId) => {
      const response = await runProcedure(dependencies, runId, procedure);

      assert.equal(response.status, "completed", `${round} 回目: ${JSON.stringify(response)}`);
      assert.deepEqual(
        response.reports.map((report) => report.result.status),
        E3_REFERENCE_ASYNC_STEP_STATUSES,
        `${round} 回目`,
      );
      assert.deepEqual(response.reports[2]?.result, {
        status: "confirmedStateRead",
        confirmed: E3_CONFIRMED_WHILE_STOPPED,
      });
      const log = dependencies.observations.read(runId);
      assert.deepEqual(observedFactsOf(log), E3_EXPECTED_FACTS, `${round} 回目`);
      assertMatchesExpectation(
        E3_WORKER_STOPPED,
        await storedSnapshot(dependencies, runId),
        log,
        "referenceAsync",
      );
    });
  }
});

const sequenceAt = (
  dependencies: WorldBossDependencies,
  runId: RunId,
  point: "accepted" | "enqueued" | "confirmed",
): number => {
  const event = dependencies.observations.read(runId).find((recorded) => recorded.point === point);
  assert.ok(event, point);
  return event.sequence;
};

test("AWS Emulator: 非同期の E1 を繰り返し流すと、毎回、押下の応答は受付済みで、確定は集計ワーカーが行う", async () => {
  const dependencies = emulatorDependencies();
  const { procedure } = E1_NORMAL;

  for (const round of roundsOf(ASYNC_E1_ROUNDS)) {
    await withAsyncRun(dependencies, procedure.initialHp, async (runId) => {
      const response = await runProcedure(dependencies, runId, procedure);

      assert.equal(response.status, "completed", `${round} 回目: ${JSON.stringify(response)}`);
      const [press] = response.reports;
      assert.equal(press?.result.status, "accepted", `${round} 回目`);
      const log = dependencies.observations.read(runId);
      const enqueued = log.find((event) => event.point === "enqueued");
      assert.deepEqual(
        [enqueued?.source, enqueued?.outcome],
        [
          "sqs",
          {
            status: "observed",
            response: {
              messageId: press?.result.status === "accepted" ? press.result.messageId : "",
            },
          },
        ],
      );
      assert.ok(
        sequenceAt(dependencies, runId, "accepted") < sequenceAt(dependencies, runId, "enqueued"),
      );
      assert.ok(
        sequenceAt(dependencies, runId, "accepted") < sequenceAt(dependencies, runId, "confirmed"),
      );
      assertMatchesExpectation(
        E1_NORMAL,
        await storedSnapshot(dependencies, runId),
        log,
        "referenceAsync",
      );
    });
  }
});

const failingFirstCommit = (store: WorldBossStore): WorldBossStore => {
  const failures = { remaining: 1 };
  return {
    ...store,
    commitVerdict: async (runId, verdict) => {
      if (failures.remaining > 0) {
        failures.remaining -= 1;
        throw new Error("保存先が応答しません");
      }
      return store.commitVerdict(runId, verdict);
    },
  };
};

test("AWS Emulator: 確定に失敗した攻撃は、削除されなかったメッセージの再配信で、一度だけ確定する", async () => {
  const store = failingFirstCommit(createEmulatorWorldBossStore({ files, checkHealth }));
  const dependencies = emulatorDependencies({ store });

  await withAsyncRun(dependencies, 3, async (runId) => {
    const pressed = await runProcedure(dependencies, runId, { initialHp: 3, steps: [PRESS_AOI] });
    const confirmation = await dependencies.observations.whenRecorded(
      runId,
      (event) => event.point === "confirmed" && event.outcome.status === "observed",
      REDELIVERY_WAIT_LIMIT_MS,
    );

    assert.equal(pressed.status, "completed", JSON.stringify(pressed));
    assert.equal(confirmation?.attackId, AOI_ATTACK_ID);
    assert.deepEqual(
      dependencies.observations
        .read(runId)
        .filter((event) => event.point === "confirmed")
        .map((event) => [event.source, event.outcome.status]),
      [
        ["worker", "failed"],
        ["database", "observed"],
      ],
    );
    const confirmed = await storedSnapshot(dependencies, runId);
    assert.equal(confirmed.boss.confirmedHp, 2);
    assert.equal(confirmed.attackResults.length, 1);
  });
});
