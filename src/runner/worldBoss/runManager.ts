import type { RunId } from "../../domain/worldBoss/attack.ts";
import type { ConfirmedSnapshot } from "../../domain/worldBoss/bossState.ts";
import type { RunDeclaration } from "../../domain/worldBoss/challenge.ts";
import { resolveConfiguration } from "../../domain/worldBoss/configurationResolution.ts";
import {
  snapshotConfiguration,
  type WorldBossConfigurationSnapshot,
} from "../../domain/worldBoss/configurationSnapshot.ts";
import { REFERENCE_SYNC_CONFIGURATION } from "../../domain/worldBoss/referenceConfigurations.ts";
import type {
  ConfirmedStateResponse,
  EndRunResponse,
  RunFailure,
  StartRunRequest,
  StartRunResponse,
  WorldBossRun,
} from "../../domain/worldBoss/run.ts";
import type { EmulatorHealth } from "../../emulator/health.ts";
import type { AwsBackend } from "../awsBackend.ts";
import { describeError } from "../describeError.ts";
import { EmulatorUnreachableError } from "../emulatorUnreachableError.ts";
import type { AsyncPath } from "./asyncPath.ts";
import type { ExperimentRig } from "./experimentRig.ts";
import type { ObservationRecorder } from "./observationRecorder.ts";
import type { WorldBossRunRegistry } from "./runRegistry.ts";
import type { WorldBossStore } from "./worldBossStore.ts";

export type WorldBossDependencies = {
  backend: AwsBackend;
  checkEmulatorHealth: () => Promise<EmulatorHealth>;
  store: WorldBossStore;
  registry: WorldBossRunRegistry;
  observations: ObservationRecorder;
  experimentRig: ExperimentRig;
  asyncPath: AsyncPath;
  issueRunId: () => RunId;
  now: () => Date;
};

export type UnknownRun = { status: "unknownRun"; runId: RunId };
export type RunAlreadyEnded = { status: "runEnded"; run: WorldBossRun };

export const unreachable = (reason: string, retryCommand: string): RunFailure => ({
  status: "emulatorUnreachable",
  reason,
  retryCommand,
});

export const failureOf = (operation: string, error: unknown): RunFailure =>
  error instanceof EmulatorUnreachableError
    ? unreachable(error.reason, error.retryCommand)
    : { status: "failed", reason: `${operation}に失敗しました: ${describeError(error)}` };

const initializeAndRead = async (
  store: WorldBossStore,
  runId: RunId,
  initialHp: number,
): Promise<ConfirmedSnapshot> => {
  await store.ensureTable();
  await store.initializeBoss(runId, initialHp);
  const confirmed = await store.readConfirmed(runId);
  if (confirmed === undefined) {
    throw new Error("初期化したボス状態を保存先から読み出せません");
  }
  return confirmed;
};

type RunSettings = {
  initialHp: number;
  configuration: WorldBossConfigurationSnapshot;
  declaration: RunDeclaration;
  rerunOfRunId: RunId | null;
};

const startIssuedRun = async (
  { store, registry, observations, experimentRig, asyncPath, now }: WorldBossDependencies,
  runId: RunId,
  settings: RunSettings,
): Promise<StartRunResponse> => {
  if (registry.find(runId) !== undefined) {
    throw new Error("発行した実行ID は既に使われています");
  }
  const confirmed = await initializeAndRead(store, runId, settings.initialHp);
  const run: WorldBossRun = { runId, ...settings, startedAt: now().toISOString(), endedAt: null };
  await asyncPath.open(run, { store, observations, registry, experimentRig });
  registry.add(run);
  return { status: "started", run, confirmed };
};

const startResolvedRun = async (
  dependencies: WorldBossDependencies,
  settings: RunSettings,
): Promise<StartRunResponse> => {
  const health = await dependencies.checkEmulatorHealth();
  if (!health.reachable) {
    return unreachable(health.reason, dependencies.backend.retryCommand);
  }
  const runId = dependencies.issueRunId();
  try {
    return await startIssuedRun(dependencies, runId, settings);
  } catch (error) {
    return failureOf(`実行 ${runId} の開始`, error);
  }
};

// 構成から実行先を解決できないときは、保存先に触れず、実行ID も発行しない。
// rerunOfRunId は、入力と制御条件を引き継ぐ元の実行。引き継ぐのは記録上の対応だけで、状態は何も持ち込まない
export const startRun = async (
  dependencies: WorldBossDependencies,
  { initialHp, configuration = REFERENCE_SYNC_CONFIGURATION, declaration = {} }: StartRunRequest,
  rerunOfRunId: RunId | null = null,
): Promise<StartRunResponse> => {
  const snapshot = snapshotConfiguration(configuration);
  const resolution = resolveConfiguration(snapshot);
  return resolution.status === "unresolved"
    ? { status: "configurationUnresolved", problems: resolution.problems }
    : startResolvedRun(dependencies, {
        initialHp,
        configuration: snapshot,
        declaration,
        rerunOfRunId,
      });
};

const readStoredState = async (
  store: WorldBossStore,
  run: WorldBossRun,
): Promise<ConfirmedStateResponse> => {
  const confirmed = await store.readConfirmed(run.runId);
  if (confirmed === undefined) {
    throw new Error("保存先にボス状態がありません");
  }
  return { status: "read", run, confirmed };
};

export const readRunState = async (
  { store, registry }: WorldBossDependencies,
  runId: RunId,
): Promise<ConfirmedStateResponse | UnknownRun | RunAlreadyEnded> => {
  const run = registry.find(runId);
  if (run === undefined) {
    return { status: "unknownRun", runId };
  }
  if (run.endedAt !== null) {
    return { status: "runEnded", run };
  }
  try {
    return await readStoredState(store, run);
  } catch (error) {
    return failureOf(`実行 ${runId} の確定状態の読出し`, error);
  }
};

// 終了済みの実行に対しては、保存先に触れずに同じ結果を返す
export const endRun = async (
  { store, registry, asyncPath, now }: WorldBossDependencies,
  runId: RunId,
): Promise<EndRunResponse | UnknownRun> => {
  const run = registry.find(runId);
  if (run === undefined) {
    return { status: "unknownRun", runId };
  }
  if (run.endedAt !== null) {
    return { status: "ended", run };
  }
  try {
    // 集計ワーカーを先に終わらせて、項目を消したあとの確定を防ぐ
    await asyncPath.close(runId);
    await store.deleteRun(runId);
    return { status: "ended", run: registry.markEnded(runId, now().toISOString()) };
  } catch (error) {
    return failureOf(`実行 ${runId} の終了`, error);
  }
};
