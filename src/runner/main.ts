import { randomUUID } from "node:crypto";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { serve } from "@hono/node-server";
import { checkEmulatorHealth } from "../emulator/health.ts";
import { emulatorFiles } from "../emulator/location.ts";
import { RUNNER_HOST, RUNNER_ORIGIN, RUNNER_PORT } from "./address.ts";
import { createRunnerApp } from "./app.ts";
import { createEmulatorGateway } from "./emulatorGateway.ts";
import { createRunHistory } from "./runs/runHistory.ts";
import { createAsyncPath, repeatingCycles } from "./worldBoss/asyncPath.ts";
import { createEmulatorWorldBossStore } from "./worldBoss/emulatorWorldBossStore.ts";
import { createExperimentRig } from "./worldBoss/experimentRig.ts";
import { createObservationRecorder } from "./worldBoss/observationRecorder.ts";
import { createWorldBossRunRegistry } from "./worldBoss/runRegistry.ts";

const repositoryRoot = path.resolve(import.meta.dirname, "..", "..");
const files = emulatorFiles(repositoryRoot);

const checkHealth = () => checkEmulatorHealth(files.caCertificatePath);
const gateway = createEmulatorGateway({ files, checkHealth });

const app = createRunnerApp({
  checkEmulatorHealth: checkHealth,
  gateway,
  history: createRunHistory(() => new Date()),
  worldBoss: {
    checkEmulatorHealth: checkHealth,
    store: createEmulatorWorldBossStore({ files, checkHealth }),
    registry: createWorldBossRunRegistry(),
    observations: createObservationRecorder(),
    experimentRig: createExperimentRig(),
    asyncPath: createAsyncPath(gateway, { repeat: repeatingCycles(pause) }),
    issueRunId: randomUUID,
    now: () => new Date(),
  },
});

serve({ fetch: app.fetch, hostname: RUNNER_HOST, port: RUNNER_PORT }, () => {
  console.log(`kumuzu runner listening on ${RUNNER_ORIGIN}`);
});
