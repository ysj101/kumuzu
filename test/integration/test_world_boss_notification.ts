import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { test } from "node:test";
import type { RunId } from "../../src/domain/worldBoss/attack.ts";
import type { WorldBossConfiguration } from "../../src/domain/worldBoss/configuration.ts";
import type { ReferenceConfiguration } from "../../src/domain/worldBoss/experimentExpectation.ts";
import { REFERENCE_CONFIGURATIONS } from "../../src/domain/worldBoss/referenceConfigurations.ts";
import { attackQueueNameOf } from "../../src/domain/worldBoss/storageBinding.ts";
import { terminalReadingOf } from "../../src/domain/worldBoss/terminalDisplayLog.ts";
import { checkEmulatorHealth } from "../../src/emulator/health.ts";
import { emulatorFiles } from "../../src/emulator/location.ts";
import { ATTACK_QUEUE_VISIBILITY_TIMEOUT_SECONDS } from "../../src/runner/worldBoss/asyncPath.ts";
import { createEmulatorWorldBossStore } from "../../src/runner/worldBoss/emulatorWorldBossStore.ts";
import { createExperimentRig } from "../../src/runner/worldBoss/experimentRig.ts";
import { readNotificationStatus } from "../../src/runner/worldBoss/notificationHold.ts";
import { createObservationRecorder } from "../../src/runner/worldBoss/observationRecorder.ts";
import { runProcedure } from "../../src/runner/worldBoss/procedureRunner.ts";
import {
  endRun,
  startRun,
  type WorldBossDependencies,
} from "../../src/runner/worldBoss/runManager.ts";
import { createWorldBossRunRegistry } from "../../src/runner/worldBoss/runRegistry.ts";
import { ASYNC_NOTIFIED_CONFIGURATION } from "../world_boss_configuration_fixtures.ts";
import {
  assertMatchesExpectation,
  observedFactsOf,
  storedSnapshot,
} from "../world_boss_experiment_harness.ts";
import {
  E4_AOI_DISPLAY_AFTER_RELEASE,
  E4_AOI_DISPLAY_WHILE_HELD,
  E4_CONFIRMED,
  E4_DELAYED_DISPLAY,
  E4_REFERENCE_NOTIFIED_LOG,
  E4_REFERENCE_NOTIFIED_STEP_STATUSES,
  E4_REFERENCE_SYNC_LOG,
  E4_REFERENCE_SYNC_STEP_STATUSES,
  E4_STATE_UPDATE,
} from "../world_boss_fixtures.ts";
import { emulatorAsyncPath, emulatorGateway } from "./emulator_async_path.ts";
import { LOCAL_EMULATOR_BACKEND } from "../../src/runner/awsBackend.ts";

const E4_ROUNDS = 10;
const E4_REREAD_ROUNDS = 3;
const E4_ASYNC_ROUNDS = 5;
const RELEASE_STEP_INDEX = 4;

const files = emulatorFiles(path.resolve(import.meta.dirname, "..", ".."));
const checkHealth = () => checkEmulatorHealth(files.caCertificatePath);

const emulatorDependencies = (): WorldBossDependencies => ({
  backend: LOCAL_EMULATOR_BACKEND,
  checkEmulatorHealth: checkHealth,
  store: createEmulatorWorldBossStore({ files, checkHealth }),
  registry: createWorldBossRunRegistry(),
  observations: createObservationRecorder(),
  experimentRig: createExperimentRig(),
  asyncPath: emulatorAsyncPath(),
  issueRunId: () => `notification-${randomUUID()}`,
  now: () => new Date(),
});

// 成否にかかわらず実行を終了して、共用のエミュレーターに項目を残さない
const withRun = async <Result>(
  dependencies: WorldBossDependencies,
  configuration: WorldBossConfiguration,
  body: (runId: RunId) => Promise<Result>,
): Promise<Result> => {
  const { initialHp } = E4_DELAYED_DISPLAY.procedure;
  const started = await startRun(dependencies, { initialHp, configuration });
  assert.equal(started.status, "started", JSON.stringify(started));
  try {
    return await body(started.run.runId);
  } finally {
    assert.equal((await endRun(dependencies, started.run.runId)).status, "ended");
  }
};

const roundsOf = (count: number): number[] =>
  Array.from({ length: count }, (unused, round) => round);

const runE4 = async (dependencies: WorldBossDependencies, runId: RunId, round: number) => {
  const response = await runProcedure(dependencies, runId, E4_DELAYED_DISPLAY.procedure);
  assert.equal(response.status, "completed", `${round} 回目: ${JSON.stringify(response)}`);
  return response.reports;
};

const assertE4Round = async (
  dependencies: WorldBossDependencies,
  reference: ReferenceConfiguration,
  expected: { statuses: string[]; facts: unknown[] },
  round: number,
): Promise<void> => {
  await withRun(dependencies, REFERENCE_CONFIGURATIONS[reference], async (runId) => {
    const reports = await runE4(dependencies, runId, round);

    assert.deepEqual(
      reports.map((report) => report.result.status),
      expected.statuses,
      `${round} 回目`,
    );
    const log = dependencies.observations.read(runId);
    assert.deepEqual(observedFactsOf(log), expected.facts, `${round} 回目`);
    assertMatchesExpectation(
      E4_DELAYED_DISPLAY,
      await storedSnapshot(dependencies, runId),
      log,
      reference,
    );
  });
};

test("AWS Emulator: E4 の手順を通知の構成で繰り返し流すと、毎回、保留中はアオイだけ HP1 で、解放で収束する", async () => {
  const dependencies = emulatorDependencies();
  const expected = {
    statuses: E4_REFERENCE_NOTIFIED_STEP_STATUSES,
    facts: observedFactsOf(E4_REFERENCE_NOTIFIED_LOG),
  };

  for (const round of roundsOf(E4_ROUNDS)) {
    await assertE4Round(dependencies, "referenceNotified", expected, round);
  }
});

test("AWS Emulator: E4 の手順を読直しの構成で流すと、通知の保留は適用不能で、通知の観測は残らない", async () => {
  const dependencies = emulatorDependencies();
  const expected = {
    statuses: E4_REFERENCE_SYNC_STEP_STATUSES,
    facts: observedFactsOf(E4_REFERENCE_SYNC_LOG),
  };

  for (const round of roundsOf(E4_REREAD_ROUNDS)) {
    await assertE4Round(dependencies, "referenceSync", expected, round);
  }
});

const queueUrlOf = async (runId: RunId): Promise<string> =>
  (
    await emulatorGateway().ensureQueue(attackQueueNameOf(runId), {
      visibilityTimeoutSeconds: ATTACK_QUEUE_VISIBILITY_TIMEOUT_SECONDS,
    })
  ).queueUrl;

test("AWS Emulator: 非同期の構成でも、集計ワーカーの確定で通知が出て、保留した通知は解放で届く", async () => {
  const dependencies = emulatorDependencies();
  const queueUrls: string[] = [];

  for (const round of roundsOf(E4_ASYNC_ROUNDS)) {
    await withRun(dependencies, ASYNC_NOTIFIED_CONFIGURATION, async (runId) => {
      queueUrls.push(await queueUrlOf(runId));
      const reports = await runE4(dependencies, runId, round);

      assert.deepEqual(reports[RELEASE_STEP_INDEX]?.result, {
        status: "notificationsReleased",
        playerId: "aoi",
        deliveredUpdates: [E4_STATE_UPDATE],
        display: E4_AOI_DISPLAY_AFTER_RELEASE,
      });
      const log = dependencies.observations.read(runId);
      const releasedAt = log.findIndex((event) => event.point === "notificationReleased");
      assert.deepEqual(
        terminalReadingOf(1, log.slice(0, releasedAt), "aoi").display,
        E4_AOI_DISPLAY_WHILE_HELD,
        `${round} 回目`,
      );
      assert.deepEqual(await storedSnapshot(dependencies, runId), E4_CONFIRMED);
      assert.deepEqual(readNotificationStatus(dependencies, runId), {
        status: "read",
        terminals: [
          { playerId: "aoi", holding: false, pendingUpdates: [] },
          { playerId: "ren", holding: false, pendingUpdates: [] },
        ],
      });
    });
  }

  for (const queueUrl of queueUrls) {
    await assert.rejects(emulatorGateway().sendMessage(queueUrl, "after-end"));
  }
});
