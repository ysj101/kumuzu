import assert from "node:assert/strict";
import type { RunId } from "../src/domain/worldBoss/attack.ts";
import type { WorldBossConfiguration } from "../src/domain/worldBoss/configuration.ts";
import type { ReferenceConfiguration } from "../src/domain/worldBoss/experimentExpectation.ts";
import type {
  ExperimentProcedure,
  ExperimentStep,
} from "../src/domain/worldBoss/experimentProcedure.ts";
import { REFERENCE_CONFIGURATIONS } from "../src/domain/worldBoss/referenceConfigurations.ts";
import type { RunRecord } from "../src/domain/worldBoss/runRecords.ts";
import { readExperimentRecord } from "../src/runner/worldBoss/experimentRig.ts";
import { armHold } from "../src/runner/worldBoss/holdGate.ts";
import { observeConfirmedState, runProcedure } from "../src/runner/worldBoss/procedureRunner.ts";
import { startRun, type WorldBossDependencies } from "../src/runner/worldBoss/runManager.ts";
import {
  pressFromTerminal,
  releaseToTerminals,
} from "../src/runner/worldBoss/terminalReflection.ts";
import { AOI_ATTACK, REN_ATTACK } from "./world_boss_experiment_harness.ts";
import { AOI_ATTACK_ID } from "./world_boss_fixtures.ts";
import { worldBossDependencies } from "./world_boss_run_harness.ts";

export const WAIT_AOI_CONFIRMED: ExperimentStep = {
  action: "awaitObservation",
  attackId: AOI_ATTACK.attackId,
  point: "confirmed",
};
export const WAIT_REN_CONFIRMED: ExperimentStep = {
  ...WAIT_AOI_CONFIRMED,
  attackId: REN_ATTACK.attackId,
};

export const recordOf = (dependencies: WorldBossDependencies, runId: RunId): RunRecord => {
  const { status, ...record } = readExperimentRecord(dependencies, runId);
  assert.equal(status, "read");
  assert.ok("run" in record);
  return record;
};

export const startedRunIn = async (
  dependencies: WorldBossDependencies,
  initialHp: number,
  drawn: ReferenceConfiguration | WorldBossConfiguration,
): Promise<RunId> => {
  const configuration = typeof drawn === "string" ? REFERENCE_CONFIGURATIONS[drawn] : drawn;
  const started = await startRun(dependencies, { initialHp, configuration });
  assert.equal(started.status, "started", JSON.stringify(started));
  return started.run.runId;
};

// 手順を、新しい実行に最後まで流した記録
export const recordAfterProcedure = async (
  procedure: ExperimentProcedure,
  reference: ReferenceConfiguration,
  dependencies: WorldBossDependencies = worldBossDependencies(),
): Promise<RunRecord> => {
  const runId = await startedRunIn(dependencies, procedure.initialHp, reference);
  const response = await runProcedure(dependencies, runId, procedure);
  assert.equal(response.status, "completed", JSON.stringify(response));
  return recordOf(dependencies, runId);
};

// 実験メニューを使わず、手で E2 を進める。観測を待つ手順は無く、確定は DB の読出しで見る
export const operateE2ByHand = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
): Promise<void> => {
  armHold(dependencies, runId, { attackId: AOI_ATTACK_ID, holdPoint: "beforeAcceptance" });
  await pressFromTerminal(dependencies, runId, AOI_ATTACK);
  await pressFromTerminal(dependencies, runId, REN_ATTACK);
  await observeConfirmedState(dependencies, runId);
  await releaseToTerminals(dependencies, runId, [AOI_ATTACK_ID]);
  await observeConfirmedState(dependencies, runId);
};

export const handOperatedE2Record = async (
  reference: ReferenceConfiguration,
  dependencies: WorldBossDependencies = worldBossDependencies(),
): Promise<RunRecord> => {
  const runId = await startedRunIn(dependencies, 1, reference);
  await operateE2ByHand(dependencies, runId);
  return recordOf(dependencies, runId);
};
