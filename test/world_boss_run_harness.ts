import type { RunId } from "../src/domain/worldBoss/attack.ts";
import { snapshotConfiguration } from "../src/domain/worldBoss/configurationSnapshot.ts";
import { REFERENCE_SYNC_CONFIGURATION } from "../src/domain/worldBoss/referenceConfigurations.ts";
import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";
import type { WorldBossDependencies } from "../src/runner/worldBoss/runManager.ts";
import { createAsyncPath, repeatingCycles } from "../src/runner/worldBoss/asyncPath.ts";
import { createExperimentRig } from "../src/runner/worldBoss/experimentRig.ts";
import { createObservationRecorder } from "../src/runner/worldBoss/observationRecorder.ts";
import { createWorldBossRunRegistry } from "../src/runner/worldBoss/runRegistry.ts";
import { createMemoryGateway } from "./memory_gateway.ts";
import { createMemoryWorldBossStore } from "./memory_world_boss_store.ts";

export const FIXED_NOW = "2026-12-05T00:00:00.000Z";

export const REFERENCE_SYNC_SNAPSHOT = snapshotConfiguration(REFERENCE_SYNC_CONFIGURATION);

const FIRST_RUN_NUMBER = 1;

export const sequentialRunIds = (): (() => RunId) => {
  const counter = { next: FIRST_RUN_NUMBER };
  return () => {
    const runId = `run-${counter.next}`;
    counter.next += 1;
    return runId;
  };
};

// 受信に失敗した集計ワーカーを、時間で再開させずに止めたままにする
export const neverResuming = (): Promise<void> => new Promise(() => undefined);

// エミュレーター無しで動く依存一式。上書きした項目だけ差し替える
export const worldBossDependencies = (
  overrides: Partial<WorldBossDependencies> = {},
): WorldBossDependencies => ({
  backend: LOCAL_EMULATOR_BACKEND,
  checkEmulatorHealth: async () => ({ reachable: true }),
  store: createMemoryWorldBossStore(),
  registry: createWorldBossRunRegistry(),
  observations: createObservationRecorder(),
  experimentRig: createExperimentRig(),
  asyncPath: createAsyncPath(createMemoryGateway(), { repeat: repeatingCycles(neverResuming) }),
  issueRunId: sequentialRunIds(),
  now: () => new Date(FIXED_NOW),
  ...overrides,
});
