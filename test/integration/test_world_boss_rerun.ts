import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { test } from "node:test";
import type { RunId } from "../../src/domain/worldBoss/attack.ts";
import type { ReferenceConfiguration } from "../../src/domain/worldBoss/experimentExpectation.ts";
import type { ExperimentProcedure } from "../../src/domain/worldBoss/experimentProcedure.ts";
import { REFERENCE_CONFIGURATIONS } from "../../src/domain/worldBoss/referenceConfigurations.ts";
import {
  compareRuns,
  type ComparisonRow,
  type ComparisonSectionId,
  type RunComparison,
} from "../../src/domain/worldBoss/runComparison.ts";
import { attackQueueNameOf } from "../../src/domain/worldBoss/storageBinding.ts";
import { checkEmulatorHealth } from "../../src/emulator/health.ts";
import { emulatorFiles } from "../../src/emulator/location.ts";
import { ATTACK_QUEUE_VISIBILITY_TIMEOUT_SECONDS } from "../../src/runner/worldBoss/asyncPath.ts";
import { createEmulatorWorldBossStore } from "../../src/runner/worldBoss/emulatorWorldBossStore.ts";
import { createExperimentRig } from "../../src/runner/worldBoss/experimentRig.ts";
import { createObservationRecorder } from "../../src/runner/worldBoss/observationRecorder.ts";
import { runProcedure } from "../../src/runner/worldBoss/procedureRunner.ts";
import { rerunFrom } from "../../src/runner/worldBoss/rerun.ts";
import {
  endRun,
  startRun,
  type WorldBossDependencies,
} from "../../src/runner/worldBoss/runManager.ts";
import { createWorldBossRunRegistry } from "../../src/runner/worldBoss/runRegistry.ts";
import { E1_NORMAL, E2_LAST_HIT, E4_DELAYED_DISPLAY } from "../world_boss_fixtures.ts";
import { operateE2ByHand, recordOf } from "../world_boss_rerun_harness.ts";
import { emulatorAsyncPath, emulatorGateway } from "./emulator_async_path.ts";
import { LOCAL_EMULATOR_BACKEND } from "../../src/runner/awsBackend.ts";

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
  issueRunId: () => `rerun-${randomUUID()}`,
  now: () => new Date(),
});

// 成否にかかわらず、始めた実行をすべて終了して、共用のエミュレーターに項目もキューも残さない
const withDependencies = async (
  body: (dependencies: WorldBossDependencies) => Promise<void>,
): Promise<void> => {
  const dependencies = emulatorDependencies();
  try {
    await body(dependencies);
  } finally {
    const ended = await Promise.all(
      dependencies.registry.list().map(({ runId }) => endRun(dependencies, runId)),
    );
    assert.deepEqual(
      ended.map(({ status }) => status),
      ended.map(() => "ended"),
    );
  }
};

const startedOn = async (
  dependencies: WorldBossDependencies,
  initialHp: number,
  reference: ReferenceConfiguration,
): Promise<RunId> => {
  const configuration = REFERENCE_CONFIGURATIONS[reference];
  const started = await startRun(dependencies, { initialHp, configuration });
  assert.equal(started.status, "started", JSON.stringify(started));
  return started.run.runId;
};

const flowedOn = async (
  dependencies: WorldBossDependencies,
  procedure: ExperimentProcedure,
  reference: ReferenceConfiguration,
): Promise<RunId> => {
  const runId = await startedOn(dependencies, procedure.initialHp, reference);
  const flowed = await runProcedure(dependencies, runId, procedure);
  assert.equal(flowed.status, "completed", JSON.stringify(flowed));
  return runId;
};

// 元の実行を流し直し、元の実行と新しい実行の比較を返す。元の実行の項目が片付いたことも確かめる
const rerunAndCompare = async (
  dependencies: WorldBossDependencies,
  sourceRunId: RunId,
  reference: ReferenceConfiguration,
): Promise<RunComparison> => {
  const configuration = REFERENCE_CONFIGURATIONS[reference];
  const rerun = await rerunFrom(dependencies, sourceRunId, { configuration });
  assert.equal(rerun.status, "rerun", JSON.stringify(rerun));
  assert.equal(rerun.outcome.status, "completed", JSON.stringify(rerun.outcome));
  assert.notEqual(rerun.run.runId, sourceRunId);
  assert.equal(rerun.run.rerunOfRunId, sourceRunId);
  assert.equal(await dependencies.store.readConfirmed(sourceRunId), undefined);
  const fresh = recordOf(dependencies, rerun.run.runId);
  assert.ok(fresh.observations.every((event) => event.runId === rerun.run.runId));
  return compareRuns(recordOf(dependencies, sourceRunId), fresh);
};

const rowOf = (
  comparison: RunComparison,
  sectionId: ComparisonSectionId,
  label: RegExp,
): ComparisonRow => {
  const rows = comparison.sections.find((section) => section.id === sectionId)?.rows ?? [];
  const row = rows.find((candidate) => label.test(candidate.label));
  assert.ok(row, `${sectionId} に ${String(label)} の行がありません`);
  return row;
};

const queueUrlOf = async (runId: RunId): Promise<string> =>
  (
    await emulatorGateway().ensureQueue(attackQueueNameOf(runId), {
      visibilityTimeoutSeconds: ATTACK_QUEUE_VISIBILITY_TIMEOUT_SECONDS,
    })
  ).queueUrl;

test("E2 を同期で流し、同じ入力を非同期に流し直すと、勝者は同じで応答が違う", async () => {
  await withDependencies(async (dependencies) => {
    const sourceRunId = await flowedOn(dependencies, E2_LAST_HIT.procedure, "referenceSync");

    const comparison = await rerunAndCompare(dependencies, sourceRunId, "referenceAsync");

    const finalState = rowOf(comparison, "finalState", /確定HP・勝者・決定打/);
    assert.equal(finalState.verdict, "same");
    assert.match(finalState.right.text, /確定HP 0.*勝者 レン/);
    assert.deepEqual(
      [/アオイの攻撃/, /レンの攻撃/].map((label) => rowOf(comparison, "responses", label).verdict),
      ["different", "different"],
    );
    assert.equal(
      rowOf(comparison, "responses", /レンの攻撃/).right.text,
      "受付済み（確定を待たずに応答）",
    );
    assert.equal(rowOf(comparison, "orders", /確定した順/).verdict, "same");
    assert.deepEqual(comparison.conditionDifferences, []);
  });
});

test("手で操作した E2 を非同期に流し直しても、押した順・受付順・確定順が保たれる", async () => {
  await withDependencies(async (dependencies) => {
    const sourceRunId = await startedOn(
      dependencies,
      E2_LAST_HIT.procedure.initialHp,
      "referenceSync",
    );
    await operateE2ByHand(dependencies, sourceRunId);

    const comparison = await rerunAndCompare(dependencies, sourceRunId, "referenceAsync");

    assert.deepEqual(
      [/押した順/, /受付に届いた順/, /確定した順/].map(
        (label) => rowOf(comparison, "orders", label).verdict,
      ),
      ["same", "same", "same"],
    );
    assert.equal(rowOf(comparison, "stateReads", /1 回目.*DB の確定HP/).verdict, "same");
  });
});

test("E1 を非同期で流し、同期に流し直すと、前の実行のキューと項目が片付いている", async () => {
  await withDependencies(async (dependencies) => {
    const sourceRunId = await flowedOn(dependencies, E1_NORMAL.procedure, "referenceAsync");
    const queueUrl = await queueUrlOf(sourceRunId);

    const comparison = await rerunAndCompare(dependencies, sourceRunId, "referenceSync");

    await assert.rejects(emulatorGateway().sendMessage(queueUrl, "after-rerun"));
    assert.equal(dependencies.asyncPath.workerStatusOf(sourceRunId), undefined);
    assert.equal(rowOf(comparison, "finalState", /確定HP・勝者・決定打/).verdict, "same");
    assert.equal(rowOf(comparison, "responses", /アオイの攻撃/).verdict, "different");
    assert.equal(rowOf(comparison, "configuration", /実行の形/).verdict, "different");
  });
});

test("E4 を通知で流し、読直しに流し直すと、解放後のアオイの表示と適用不能の手順が違う", async () => {
  await withDependencies(async (dependencies) => {
    const sourceRunId = await flowedOn(
      dependencies,
      E4_DELAYED_DISPLAY.procedure,
      "referenceNotified",
    );

    const comparison = await rerunAndCompare(dependencies, sourceRunId, "referenceSync");

    const releasedAoi = rowOf(comparison, "stateReads", /2 回目.*アオイの端末/);
    assert.match(releasedAoi.left.text, /^表示HP 0／/);
    assert.match(releasedAoi.right.text, /^表示HP 1／/);
    assert.equal(releasedAoi.verdict, "different");
    assert.equal(rowOf(comparison, "stateReads", /1 回目.*アオイの端末/).verdict, "same");
    assert.equal(
      rowOf(comparison, "inapplicable", /適用不能/).right.text,
      "通知の保留（アオイ）、通知の解放（アオイ）",
    );
    assert.equal(rowOf(comparison, "finalState", /確定HP・勝者・決定打/).verdict, "same");
  });
});
