import { randomUUID } from "node:crypto";
import path from "node:path";
import { checkEmulatorHealth } from "../../src/emulator/health.ts";
import { emulatorFiles } from "../../src/emulator/location.ts";
import { LOCAL_EMULATOR_BACKEND } from "../../src/runner/awsBackend.ts";
import { createEmulatorWorldBossStore } from "../../src/runner/worldBoss/emulatorWorldBossStore.ts";
import { createExperimentRig } from "../../src/runner/worldBoss/experimentRig.ts";
import { createObservationRecorder } from "../../src/runner/worldBoss/observationRecorder.ts";
import type { WorldBossDependencies } from "../../src/runner/worldBoss/runManager.ts";
import { createWorldBossRunRegistry } from "../../src/runner/worldBoss/runRegistry.ts";
import { describeNotificationScenarios } from "../world_boss_notification_scenarios.ts";
import { emulatorAsyncPath, emulatorGateway } from "./emulator_async_path.ts";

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

describeNotificationScenarios("AWS Emulator", {
  dependencies: emulatorDependencies,
  gateway: emulatorGateway,
});
