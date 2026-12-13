import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { test } from "node:test";
import type { RunId } from "../../src/domain/worldBoss/attack.ts";
import { attackProgressesOf } from "../../src/domain/worldBoss/attackProgress.ts";
import type { WorldBossConfiguration } from "../../src/domain/worldBoss/configuration.ts";
import type { ReferenceConfiguration } from "../../src/domain/worldBoss/experimentExpectation.ts";
import type { ExperimentProcedure } from "../../src/domain/worldBoss/experimentProcedure.ts";
import type { ObservationLog } from "../../src/domain/worldBoss/observationEvent.ts";
import {
  attackOrderLinesOf,
  historyRowsOf,
} from "../../src/domain/worldBoss/observationHistory.ts";
import {
  REFERENCE_ASYNC_CONFIGURATION,
  REFERENCE_CONFIGURATIONS,
  REFERENCE_NOTIFIED_CONFIGURATION,
} from "../../src/domain/worldBoss/referenceConfigurations.ts";
import { WORKER_NOT_APPLICABLE_REASON } from "../../src/domain/worldBoss/stepApplicability.ts";
import { attackQueueNameOf } from "../../src/domain/worldBoss/storageBinding.ts";
import { terminalReadingOf } from "../../src/domain/worldBoss/terminalDisplayLog.ts";
import { checkEmulatorHealth } from "../../src/emulator/health.ts";
import { emulatorFiles, type EmulatorFiles } from "../../src/emulator/location.ts";
import { createEmulatorGateway } from "../../src/runner/emulatorGateway.ts";
import {
  ATTACK_QUEUE_VISIBILITY_TIMEOUT_SECONDS,
  createAsyncPath,
  repeatingCycles,
} from "../../src/runner/worldBoss/asyncPath.ts";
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
import { pressFromTerminal } from "../../src/runner/worldBoss/terminalReflection.ts";
import { readTallyWorkerStatus } from "../../src/runner/worldBoss/workerControl.ts";
import {
  ATTACK_DURING_OUTAGE,
  ATTACK_ON_STALE_RUN,
  observationsAfterRecovery,
  observationsDuringOutage,
  startSceneBeforeOutage,
} from "../../scripts/worldBossOutage/outageChecks.ts";
import type { Observation } from "../../scripts/worldBossSpike/observation.ts";
import {
  assertMatchesExpectation,
  observedFactsOf,
  storedSnapshot,
} from "../world_boss_experiment_harness.ts";
import {
  AOI_ATTACK_ID,
  E1_NORMAL,
  E1_REFERENCE_SYNC_LOG,
  E2_LAST_HIT,
  E3_REFERENCE_SYNC_LOG,
  E3_REFERENCE_SYNC_STEP_STATUSES,
  E3_WORKER_STOPPED,
  E5_SIMULTANEOUS_AND_RESEND,
  REN_ATTACK_ID,
} from "../world_boss_fixtures.ts";
import { LOCAL_EMULATOR_BACKEND } from "../../src/runner/awsBackend.ts";

const E1_ROUNDS = 3;
const E2_ROUNDS = 3;
const E5_ROUNDS = 10;

const realFiles = emulatorFiles(path.resolve(import.meta.dirname, "..", ".."));
// 正常に止まったエミュレーターは証明書を消す。証明書の無い場所は、実行部から見て、止まったエミュレーターと同じ
const filesOfStoppedEmulator = emulatorFiles(path.join(import.meta.dirname, "no-emulator-state"));

type SwitchableFiles = { files: EmulatorFiles; pointTo: (next: EmulatorFiles) => void };

const switchableFiles = (): SwitchableFiles => {
  const pointed = { files: realFiles };
  return {
    files: {
      get stateDirectory() {
        return pointed.files.stateDirectory;
      },
      get caCertificatePath() {
        return pointed.files.caCertificatePath;
      },
      get credentialsPath() {
        return pointed.files.credentialsPath;
      },
    },
    pointTo: (next) => {
      pointed.files = next;
    },
  };
};

// 実行部（src/runner/main.ts）と同じ組み立て。本物の保存先と SQS の窓口を、証明書と認証情報の場所だけ変えられるようにする
const runnerDependencies = (files: EmulatorFiles = realFiles): WorldBossDependencies => {
  const checkHealth = () => checkEmulatorHealth(files.caCertificatePath);
  const gateway = createEmulatorGateway({ files, checkHealth });
  return {
    backend: LOCAL_EMULATOR_BACKEND,
    checkEmulatorHealth: checkHealth,
    store: createEmulatorWorldBossStore({ files, checkHealth }),
    registry: createWorldBossRunRegistry(),
    observations: createObservationRecorder(),
    experimentRig: createExperimentRig(),
    asyncPath: createAsyncPath(gateway, { repeat: repeatingCycles(pause) }),
    issueRunId: () => `acceptance-${randomUUID()}`,
    now: () => new Date(),
  };
};

// 成否にかかわらず、始めた実行をすべて終了して、共用のエミュレーターに項目もキューも残さない
const endingAllRuns = async (
  dependencies: WorldBossDependencies,
  body: () => Promise<void>,
): Promise<void> => {
  try {
    await body();
  } finally {
    const runIds = dependencies.registry.list().map(({ runId }) => runId);
    const ended = await Promise.all(runIds.map((runId) => endRun(dependencies, runId)));
    assert.deepEqual(
      ended.map(({ status }) => status),
      ended.map(() => "ended"),
    );
  }
};

type Flowed = { runId: RunId; log: ObservationLog; statuses: string[]; reasons: string[] };

const flowedOn = async (
  dependencies: WorldBossDependencies,
  procedure: ExperimentProcedure,
  reference: ReferenceConfiguration,
): Promise<Flowed> => {
  const configuration = REFERENCE_CONFIGURATIONS[reference];
  const started = await startRun(dependencies, { initialHp: procedure.initialHp, configuration });
  assert.equal(started.status, "started", JSON.stringify(started));
  const { runId } = started.run;
  const flowed = await runProcedure(dependencies, runId, procedure);
  assert.equal(flowed.status, "completed", JSON.stringify(flowed));
  const results = flowed.reports.map(({ result }) => result);
  return {
    runId,
    log: dependencies.observations.read(runId),
    statuses: results.map(({ status }) => status),
    reasons: results.flatMap((result) =>
      result.status === "notApplicable" ? [result.reason] : [],
    ),
  };
};

const roundsOf = (count: number): number[] =>
  Array.from({ length: count }, (unused, round) => round);

const displayedHpsOf = (initialHp: number, log: ObservationLog): number[] => [
  terminalReadingOf(initialHp, log, "aoi").display.displayedHp,
  terminalReadingOf(initialHp, log, "ren").display.displayedHp,
];

test("AWS Emulator: E1 — 入力の攻撃ID から DB 上の HP2・勝者未確定まで追え、両端末が HP2 を見せる", async () => {
  const dependencies = runnerDependencies();
  const { procedure } = E1_NORMAL;

  await endingAllRuns(dependencies, async () => {
    for (const round of roundsOf(E1_ROUNDS)) {
      const { runId, log } = await flowedOn(dependencies, procedure, "referenceSync");

      const [progress, ...otherAttacks] = attackProgressesOf(log);
      assert.deepEqual(otherAttacks, [], `${round} 回目`);
      assert.equal(progress?.attackId, AOI_ATTACK_ID);
      assert.deepEqual(
        progress?.stages.map(({ point, source, status }) => [point, source, status]),
        [
          ["pressed", "terminal", "observed"],
          ["accepted", "reception", "observed"],
          ["confirmed", "database", "observed"],
        ],
      );
      const stored = await storedSnapshot(dependencies, runId);
      assert.deepEqual(stored.attackResults, [progress?.result]);
      assert.deepEqual(
        [stored.boss.confirmedHp, stored.boss.lastHit, progress?.result?.confirmedHp],
        [2, null, 2],
      );
      assert.deepEqual(displayedHpsOf(procedure.initialHp, log), [2, 2], `${round} 回目`);
      assert.deepEqual(observedFactsOf(log), observedFactsOf(E1_REFERENCE_SYNC_LOG));
    }
  });
});

const headlinesOf = (log: ObservationLog): (string | null)[] =>
  attackOrderLinesOf(log).map(({ headline }) => headline);

test("AWS Emulator: E2 — 勝者はレンで、アオイの押下が先だった事実が残り、後続の攻撃は勝者を上書きしない", async () => {
  const dependencies = runnerDependencies();

  await endingAllRuns(dependencies, async () => {
    for (const round of roundsOf(E2_ROUNDS)) {
      const { runId } = await flowedOn(dependencies, E2_LAST_HIT.procedure, "referenceSync");
      const decided = await storedSnapshot(dependencies, runId);
      assert.equal(decided.boss.lastHit?.winnerPlayerId, "ren", `${round} 回目`);

      const later = [
        await pressFromTerminal(dependencies, runId, ATTACK_DURING_OUTAGE),
        await pressFromTerminal(dependencies, runId, ATTACK_ON_STALE_RUN),
      ];

      assert.deepEqual(
        later.map((response) => response.status === "confirmed" && response.result.outcome),
        ["rejectedAfterDefeat", "rejectedAfterDefeat"],
      );
      const overwritten = await storedSnapshot(dependencies, runId);
      assert.deepEqual(overwritten.boss, decided.boss, `${round} 回目`);
      assert.deepEqual(overwritten.boss.lastHit, {
        winnerPlayerId: "ren",
        decisiveAttackId: REN_ATTACK_ID,
      });
      assert.deepEqual(headlinesOf(dependencies.observations.read(runId)), [
        "アオイが先に押した",
        "レンが先に受付に届いた",
        "レンが先に確定した",
      ]);
    }
  });
});

test("AWS Emulator: E3 — 同期構成では、集計ワーカーの停止と再開を適用不能と理由つきで示し、観測にも状態にも残さない", async () => {
  const dependencies = runnerDependencies();

  await endingAllRuns(dependencies, async () => {
    const { runId, log, statuses, reasons } = await flowedOn(
      dependencies,
      E3_WORKER_STOPPED.procedure,
      "referenceSync",
    );

    assert.deepEqual(statuses, E3_REFERENCE_SYNC_STEP_STATUSES);
    assert.deepEqual(reasons, [WORKER_NOT_APPLICABLE_REASON, WORKER_NOT_APPLICABLE_REASON]);
    assert.deepEqual(observedFactsOf(log), observedFactsOf(E3_REFERENCE_SYNC_LOG));
    assert.deepEqual(readTallyWorkerStatus(dependencies, runId), {
      status: "notApplicable",
      reason: WORKER_NOT_APPLICABLE_REASON,
    });
    assertMatchesExpectation(E3_WORKER_STOPPED, await storedSnapshot(dependencies, runId), log);
  });
});

const historyPointsOf = (log: ObservationLog, attackId: string): string[] =>
  historyRowsOf(log)
    .filter((row) => row.attackId === attackId && row.status === "observed")
    .map(({ point }) => point);

const countOf = (points: string[], point: string): number =>
  points.filter((candidate) => candidate === point).length;

const ONE_ATTACK = { pressed: 1, accepted: 1, confirmed: 1 };
const ATTACK_AND_RESEND = { pressed: 2, accepted: 2, confirmed: 2 };

const historyCountsOf = (log: ObservationLog, attackId: string): typeof ONE_ATTACK => {
  const points = historyPointsOf(log, attackId);
  return {
    pressed: countOf(points, "pressed"),
    accepted: countOf(points, "accepted"),
    confirmed: countOf(points, "confirmed"),
  };
};

test("AWS Emulator: E5 — どちらが勝っても、両攻撃と決定打の再送が履歴に並び、勝者記録は 1 人で HP は 0 のまま", async () => {
  const dependencies = runnerDependencies();
  const { procedure } = E5_SIMULTANEOUS_AND_RESEND;

  await endingAllRuns(dependencies, async () => {
    for (const round of roundsOf(E5_ROUNDS)) {
      const { runId, log } = await flowedOn(dependencies, procedure, "referenceSync");

      const stored = await storedSnapshot(dependencies, runId);
      const decisiveAttackId = stored.boss.lastHit?.decisiveAttackId;
      assert.ok(decisiveAttackId, `${round} 回目`);
      const loserAttackId = decisiveAttackId === AOI_ATTACK_ID ? REN_ATTACK_ID : AOI_ATTACK_ID;
      assert.deepEqual(historyCountsOf(log, decisiveAttackId), ATTACK_AND_RESEND, `${round} 回目`);
      assert.deepEqual(historyCountsOf(log, loserAttackId), ONE_ATTACK, `${round} 回目`);
      assert.deepEqual(
        [stored.boss.confirmedHp, stored.boss.stateVersion, stored.attackResults.length],
        [0, 1, 2],
        `${round} 回目`,
      );
      assert.deepEqual(
        stored.attackResults.filter(({ outcome }) => outcome === "hitConfirmed").length,
        1,
      );
    }
  });
});

const unexpectedOf = (observations: Observation[]): string[] =>
  observations.flatMap(({ question, observed, verdict }) =>
    verdict === "unexpected" ? [`${question} → ${observed}`] : [],
  );

const E6_SCENES: [string, WorldBossConfiguration][] = [
  ["同期・通知の構成", REFERENCE_NOTIFIED_CONFIGURATION],
  ["非同期・読直しの構成", REFERENCE_ASYNC_CONFIGURATION],
];

// エミュレーターを起動し直すと消える、その実行の項目とキューを消す。テーブルは共用なので消さない
const vanishResourcesOf = async (runId: RunId): Promise<string> => {
  const { store } = runnerDependencies();
  const gateway = createEmulatorGateway({
    files: realFiles,
    checkHealth: () => checkEmulatorHealth(realFiles.caCertificatePath),
  });
  const { queueUrl } = await gateway.ensureQueue(attackQueueNameOf(runId), {
    visibilityTimeoutSeconds: ATTACK_QUEUE_VISIBILITY_TIMEOUT_SECONDS,
  });
  await gateway.deleteQueue(queueUrl);
  await store.deleteRun(runId);
  return queueUrl;
};

for (const [label, configuration] of E6_SCENES) {
  test(`AWS Emulator: E6（証明書の無い場所で代替）— ${label}：届かないあいだは失敗だけが残り、戻したあとの新しい実行と流し直しに前回が混ざらない`, async () => {
    const switchable = switchableFiles();
    const dependencies = runnerDependencies(switchable.files);

    await endingAllRuns(dependencies, async () => {
      const scene = await startSceneBeforeOutage(dependencies, label, configuration);

      switchable.pointTo(filesOfStoppedEmulator);
      const during = await observationsDuringOutage(dependencies, scene);
      switchable.pointTo(realFiles);

      assert.deepEqual(unexpectedOf(during), []);
      assert.match(during.map(({ observed }) => observed).join("\n"), /起動していません/);
      await vanishResourcesOf(scene.runId);

      const after = await observationsAfterRecovery(dependencies, scene);

      assert.deepEqual(unexpectedOf(after), []);
      assert.deepEqual(
        after.filter(({ verdict }) => verdict === "recorded"),
        [],
      );
    });
  });
}
