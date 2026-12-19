import type { OpenDatabase } from "./reservation/routes.ts";
import type { Hono } from "hono";
import type { RunId } from "../domain/worldBoss/attack.ts";
import type { EmulatorHealth } from "../emulator/health.ts";
import { createRunnerApp } from "./app.ts";
import type { AwsBackend } from "./awsBackend.ts";
import type { MessagingGateway } from "./messagingGateway.ts";
import type { PrivateNetwork } from "./privateDatabase/privateNetwork.ts";
import { createAsyncPath, repeatingCycles } from "./worldBoss/asyncPath.ts";
import { createExperimentRig } from "./worldBoss/experimentRig.ts";
import { createObservationRecorder } from "./worldBoss/observationRecorder.ts";
import type { WorldBossDependencies } from "./worldBoss/runManager.ts";
import { createWorldBossRunRegistry } from "./worldBoss/runRegistry.ts";
import type { WorldBossStore } from "./worldBoss/worldBossStore.ts";

// 実行部が外から受け取るもの。AWS の模倣への届け方と、時刻・ID・待機の出所
export type RunnerHost = {
  backend: AwsBackend;
  checkHealth: () => Promise<EmulatorHealth>;
  gateway: MessagingGateway;
  store: WorldBossStore;
  openReservationDb?: OpenDatabase;
  privateNetwork: PrivateNetwork;
  pause: (durationMs: number) => Promise<void>;
  issueRunId: () => RunId;
  now: () => Date;
};

// 実行の記録・観測・実験装置は、ここで作るたびに新しく持つ
export const composeWorldBossDependencies = ({
  backend,
  checkHealth,
  gateway,
  store,
  pause,
  issueRunId,
  now,
}: RunnerHost): WorldBossDependencies => ({
  backend,
  checkEmulatorHealth: checkHealth,
  store,
  registry: createWorldBossRunRegistry(),
  observations: createObservationRecorder(),
  experimentRig: createExperimentRig(),
  asyncPath: createAsyncPath(gateway, { repeat: repeatingCycles(pause) }),
  issueRunId,
  now,
});

export const composeRunnerApp = (host: RunnerHost): Hono =>
  createRunnerApp({
    backend: host.backend,
    checkEmulatorHealth: host.checkHealth,
    gateway: host.gateway,
    now: host.now,
    worldBoss: composeWorldBossDependencies(host),
    openReservationDb: host.openReservationDb,
    privateNetwork: host.privateNetwork,
  });
