import type { WorldBossConfiguration } from "../../src/domain/worldBoss/configuration.ts";
import {
  REFERENCE_ASYNC_CONFIGURATION,
  REFERENCE_NOTIFIED_CONFIGURATION,
} from "../../src/domain/worldBoss/referenceConfigurations.ts";
import { endRun, type WorldBossDependencies } from "../../src/runner/worldBoss/runManager.ts";
import {
  judged,
  type Observation,
  type ObservationSection,
} from "../worldBossSpike/observation.ts";
import {
  observationsAfterRecovery,
  observationsDuringOutage,
  startSceneBeforeOutage,
  type OutageScene,
} from "./outageChecks.ts";

const SCENES: [string, WorldBossConfiguration][] = [
  ["同期・通知の構成", REFERENCE_NOTIFIED_CONFIGURATION],
  ["非同期・読直しの構成", REFERENCE_ASYNC_CONFIGURATION],
];

// AWS の模倣の止め方と起こし方。ローカルはコンテナ、ブラウザ内は Worker
export type OutageControl = { stop: () => Promise<void>; start: () => Promise<void> };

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
  control: OutageControl,
  scenes: OutageScene[],
): Promise<Observation[][]> => {
  await control.stop();
  try {
    return await inTurn(scenes, (scene) => observationsDuringOutage(dependencies, scene));
  } finally {
    await control.start();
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

const observeAll = async (
  dependencies: WorldBossDependencies,
  control: OutageControl,
): Promise<ObservationSection[]> => {
  const scenes = await inTurn(SCENES, ([label, configuration]) =>
    startSceneBeforeOutage(dependencies, label, configuration),
  );
  const during = await observeAcrossOutage(dependencies, control, scenes);
  const after = await inTurn(scenes, (scene) => observationsAfterRecovery(dependencies, scene));
  return [
    ...sectionsOf("停止中", scenes, during),
    ...sectionsOf("起動し直したあと", scenes, after),
  ];
};

// E6 の通し。途中で失敗しても、始めた実行は終了して、項目とキューを残さない
export const verifyAcrossOutage = async (
  dependencies: WorldBossDependencies,
  control: OutageControl,
): Promise<{ sections: ObservationSection[]; cleanup: ObservationSection }> => {
  try {
    const sections = await observeAll(dependencies, control);
    return { sections, cleanup: await cleanupSection(dependencies) };
  } catch (error) {
    throw new Error(
      `E6 の通しが途中で止まりました（後始末：${JSON.stringify(await cleanupSection(dependencies))}）`,
      {
        cause: error,
      },
    );
  }
};
