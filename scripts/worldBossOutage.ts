import { randomUUID } from "node:crypto";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import type { WorldBossConfiguration } from "../src/domain/worldBoss/configuration.ts";
import {
  REFERENCE_ASYNC_CONFIGURATION,
  REFERENCE_NOTIFIED_CONFIGURATION,
} from "../src/domain/worldBoss/referenceConfigurations.ts";
import { checkEmulatorHealth } from "../src/emulator/health.ts";
import { EMULATOR_START_COMMAND } from "../src/emulator/emulatorAddress.ts";
import { emulatorFiles } from "../src/emulator/location.ts";
import { describeError } from "../src/runner/describeError.ts";
import { createEmulatorGateway } from "../src/runner/emulatorGateway.ts";
import { createAsyncPath, repeatingCycles } from "../src/runner/worldBoss/asyncPath.ts";
import { createEmulatorWorldBossStore } from "../src/runner/worldBoss/emulatorWorldBossStore.ts";
import { createExperimentRig } from "../src/runner/worldBoss/experimentRig.ts";
import { createObservationRecorder } from "../src/runner/worldBoss/observationRecorder.ts";
import { endRun, type WorldBossDependencies } from "../src/runner/worldBoss/runManager.ts";
import { createWorldBossRunRegistry } from "../src/runner/worldBoss/runRegistry.ts";
import { announcementOf, isConfirmed } from "./worldBossOutage/announcement.ts";
import {
  runningVersionOf,
  startAndWait,
  stopAndWait,
  type EmulatorContainer,
} from "./worldBossOutage/emulatorContainer.ts";
import {
  observationsAfterRecovery,
  observationsDuringOutage,
  startSceneBeforeOutage,
  type OutageScene,
} from "./worldBossOutage/outageChecks.ts";
import {
  formatSections,
  hasUnexpected,
  judged,
  type Observation,
  type ObservationSection,
} from "./worldBossSpike/observation.ts";
import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";

const SCENES: [string, WorldBossConfiguration][] = [
  ["同期・通知の構成", REFERENCE_NOTIFIED_CONFIGURATION],
  ["非同期・読直しの構成", REFERENCE_ASYNC_CONFIGURATION],
];

const files = emulatorFiles(path.resolve(import.meta.dirname, ".."));
const checkHealth = () => checkEmulatorHealth(files.caCertificatePath);
const sharedEmulator: EmulatorContainer = { stateDirectory: files.stateDirectory, checkHealth };

// 実行部（src/runner/main.ts）と同じ組み立て
const runnerDependencies = (): WorldBossDependencies => {
  const gateway = createEmulatorGateway({ files, checkHealth });
  return {
    backend: LOCAL_EMULATOR_BACKEND,
    checkEmulatorHealth: checkHealth,
    store: createEmulatorWorldBossStore({ files, checkHealth }),
    registry: createWorldBossRunRegistry(),
    observations: createObservationRecorder(),
    experimentRig: createExperimentRig(),
    asyncPath: createAsyncPath(gateway, { repeat: repeatingCycles(pause) }),
    issueRunId: randomUUID,
    now: () => new Date(),
  };
};

const inTurn = async <Item, Result>(
  items: Item[],
  act: (item: Item) => Promise<Result>,
): Promise<Result[]> => {
  const results: Result[] = [];
  for (const item of items) {
    results.push(await act(item));
  }
  return results;
};

const startScenes = (dependencies: WorldBossDependencies): Promise<OutageScene[]> =>
  inTurn(SCENES, ([label, configuration]) =>
    startSceneBeforeOutage(dependencies, label, configuration),
  );

const sectionsOf = (
  phase: string,
  scenes: OutageScene[],
  observationsByScene: Observation[][],
): ObservationSection[] =>
  scenes.map(({ label }, index) => ({
    title: `${phase}：${label}`,
    observations: observationsByScene[index] ?? [],
  }));

// 止めたあとは、確認が途中で失敗しても、必ず起動し直す
const observeAcrossOutage = async (
  dependencies: WorldBossDependencies,
  scenes: OutageScene[],
): Promise<Observation[][]> => {
  await stopAndWait(sharedEmulator);
  try {
    return await inTurn(scenes, (scene) => observationsDuringOutage(dependencies, scene));
  } finally {
    await startAndWait(sharedEmulator);
  }
};

const endedStatusOf = async (
  dependencies: WorldBossDependencies,
  runId: string,
): Promise<string> => {
  const ended = await endRun(dependencies, runId);
  return ended.status === "ended" ? "ended" : `${runId}: ${JSON.stringify(ended)}`;
};

const cleanupSection = async (dependencies: WorldBossDependencies): Promise<ObservationSection> => {
  const runIds = dependencies.registry.list().map(({ runId }) => runId);
  const statuses = await inTurn(runIds, (runId) => endedStatusOf(dependencies, runId));
  const failures = statuses.filter((status) => status !== "ended");
  const observed = failures.length === 0 ? "すべて終了できた" : failures.join(" / ");
  return {
    title: "後始末",
    observations: [judged("始めた実行をすべて終了する", observed, failures.length === 0)],
  };
};

const versionSection = (before: string, after: string): ObservationSection => ({
  title: "エミュレーターの版",
  observations: [
    judged(
      "起動し直す前と後で、版が同じ",
      `${before} → ${after}`.replaceAll("\n", "、"),
      before === after,
    ),
  ],
});

const observeAll = async (dependencies: WorldBossDependencies): Promise<ObservationSection[]> => {
  const versionBefore = await runningVersionOf(sharedEmulator);
  const scenes = await startScenes(dependencies);
  const during = await observeAcrossOutage(dependencies, scenes);
  const versionAfter = await runningVersionOf(sharedEmulator);
  const after = await inTurn(scenes, (scene) => observationsAfterRecovery(dependencies, scene));
  return [
    versionSection(versionBefore, versionAfter),
    ...sectionsOf("停止中", scenes, during),
    ...sectionsOf("起動し直したあと", scenes, after),
  ];
};

// 途中で失敗しても、始めた実行は終了して、項目とキューを残さない
const verify = async (): Promise<ObservationSection[]> => {
  const dependencies = runnerDependencies();
  try {
    return [...(await observeAll(dependencies)), await cleanupSection(dependencies)];
  } catch (error) {
    console.error(formatSections([await cleanupSection(dependencies)]));
    throw error;
  }
};

const main = async (): Promise<number> => {
  const confirmed = isConfirmed(process.argv);
  console.log(announcementOf(confirmed));
  if (!confirmed) {
    return 1;
  }
  if (!(await checkHealth()).reachable) {
    console.error(
      `AWS Emulator が起動していません。先に ${EMULATOR_START_COMMAND} を実行してください`,
    );
    return 1;
  }
  const sections = await verify();
  console.log(formatSections(sections));
  return hasUnexpected(sections) ? 1 : 0;
};

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`E6 の確認を最後まで実行できませんでした: ${describeError(error)}`);
  process.exitCode = 1;
}
// 終了できなかった実行の集計ワーカーが残っていても、ここで終わる
process.exit();
