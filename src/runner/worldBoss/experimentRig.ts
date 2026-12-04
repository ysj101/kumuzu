import type { RunId } from "../../domain/worldBoss/attack.ts";
import type { ExperimentRecordResponse } from "../../domain/worldBoss/experimentControl.ts";
import type { ExperimentStep } from "../../domain/worldBoss/experimentProcedure.ts";
import type { UnknownRun, WorldBossDependencies } from "./runManager.ts";

export const DEFAULT_OBSERVATION_WAIT_LIMIT_MS = 10_000;

// 実験装置が実行ごとに覚えるのは、実行した手順だけ。保留中の攻撃も押下の内容も、手順から読む
export type ExperimentRig = {
  executedStepsOf: (runId: RunId) => ExperimentStep[];
  remember: (runId: RunId, step: ExperimentStep) => void;
  observationWaitLimitMs: number;
};

// 実行した手順は実行部のメモリにだけ持つ。実行部を再起動すると消える
export const createExperimentRig = (
  observationWaitLimitMs = DEFAULT_OBSERVATION_WAIT_LIMIT_MS,
): ExperimentRig => {
  const stepsByRunId = new Map<RunId, ExperimentStep[]>();
  const executedStepsOf = (runId: RunId): ExperimentStep[] => [...(stepsByRunId.get(runId) ?? [])];
  return {
    executedStepsOf,
    remember: (runId, step) => {
      stepsByRunId.set(runId, [...executedStepsOf(runId), step]);
    },
    observationWaitLimitMs,
  };
};

// 終了した実行の記録も、実行部が覚えているあいだは読める
export const readExperimentRecord = (
  {
    registry,
    observations,
    experimentRig,
  }: Pick<WorldBossDependencies, "registry" | "observations" | "experimentRig">,
  runId: RunId,
): ExperimentRecordResponse | UnknownRun => {
  const run = registry.find(runId);
  if (run === undefined) {
    return { status: "unknownRun", runId };
  }
  return {
    status: "read",
    run,
    executedSteps: experimentRig.executedStepsOf(runId),
    observations: observations.read(runId),
  };
};
