import { randomUUID } from "node:crypto";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { checkEmulatorHealth } from "../src/emulator/health.ts";
import { EMULATOR_START_COMMAND } from "../src/emulator/emulatorAddress.ts";
import { emulatorFiles } from "../src/emulator/location.ts";
import { describeError } from "../src/runner/describeError.ts";
import { createEmulatorGateway } from "../src/runner/emulatorGateway.ts";
import { createAsyncPath, repeatingCycles } from "../src/runner/worldBoss/asyncPath.ts";
import { createEmulatorWorldBossStore } from "../src/runner/worldBoss/emulatorWorldBossStore.ts";
import { createExperimentRig } from "../src/runner/worldBoss/experimentRig.ts";
import { createObservationRecorder } from "../src/runner/worldBoss/observationRecorder.ts";
import type { WorldBossDependencies } from "../src/runner/worldBoss/runManager.ts";
import { createWorldBossRunRegistry } from "../src/runner/worldBoss/runRegistry.ts";
import { announcementOf, isConfirmed } from "./worldBossOutage/announcement.ts";
import {
  runningVersionOf,
  startAndWait,
  stopAndWait,
  type EmulatorContainer,
} from "./worldBossOutage/emulatorContainer.ts";
import { verifyAcrossOutage } from "./worldBossOutage/outageFlow.ts";
import {
  formatSections,
  hasUnexpected,
  judged,
  type ObservationSection,
} from "./worldBossSpike/observation.ts";
import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";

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

const verify = async (): Promise<ObservationSection[]> => {
  const versionBefore = await runningVersionOf(sharedEmulator);
  const { sections, cleanup } = await verifyAcrossOutage(runnerDependencies(), {
    stop: () => stopAndWait(sharedEmulator),
    start: () => startAndWait(sharedEmulator),
  });
  const versionAfter = await runningVersionOf(sharedEmulator);
  return [versionSection(versionBefore, versionAfter), ...sections, cleanup];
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
