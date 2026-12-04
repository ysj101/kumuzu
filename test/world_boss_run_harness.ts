import type { RunId } from "../src/domain/worldBoss/attack.ts";
import { snapshotConfiguration } from "../src/domain/worldBoss/configurationSnapshot.ts";
import { REFERENCE_SYNC_CONFIGURATION } from "../src/domain/worldBoss/referenceConfigurations.ts";
import type { WorldBossDependencies } from "../src/runner/worldBoss/runManager.ts";
import { createExperimentRig } from "../src/runner/worldBoss/experimentRig.ts";
import { createObservationRecorder } from "../src/runner/worldBoss/observationRecorder.ts";
import { createWorldBossRunRegistry } from "../src/runner/worldBoss/runRegistry.ts";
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

// エミュレーター無しで動く依存一式。上書きした項目だけ差し替える
export const worldBossDependencies = (
  overrides: Partial<WorldBossDependencies> = {},
): WorldBossDependencies => ({
  checkEmulatorHealth: async () => ({ reachable: true }),
  store: createMemoryWorldBossStore(),
  registry: createWorldBossRunRegistry(),
  observations: createObservationRecorder(),
  experimentRig: createExperimentRig(),
  issueRunId: sequentialRunIds(),
  now: () => new Date(FIXED_NOW),
  ...overrides,
});
