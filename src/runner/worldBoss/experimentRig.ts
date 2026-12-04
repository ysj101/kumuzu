import type { RunId } from "../../domain/worldBoss/attack.ts";
import type { ExperimentRecordResponse } from "../../domain/worldBoss/experimentControl.ts";
import type { ExperimentStep } from "../../domain/worldBoss/experimentProcedure.ts";
import type { RunRecord, RunRecordsResponse } from "../../domain/worldBoss/runRecords.ts";
import type { UnknownRun, WorldBossDependencies } from "./runManager.ts";

export const DEFAULT_OBSERVATION_WAIT_LIMIT_MS = 10_000;
const BEFORE_FIRST_SEQUENCE = 0;

// 実験装置が実行ごとに覚えるのは、実行した手順と、その手順を始めた位置だけ。
// 保留中の攻撃も押下の内容も、手順から読む。位置は、その時点で記録済みだった最後の観測番号
export type ExperimentRig = {
  executedStepsOf: (runId: RunId) => ExperimentStep[];
  stepStartSequencesOf: (runId: RunId) => number[];
  remember: (runId: RunId, step: ExperimentStep, lastSequenceBeforeStep: number) => void;
  observationWaitLimitMs: number;
};

type RememberedStep = { step: ExperimentStep; lastSequenceBeforeStep: number };

// 実行した手順は実行部のメモリにだけ持つ。実行部を再起動すると消える
export const createExperimentRig = (
  observationWaitLimitMs = DEFAULT_OBSERVATION_WAIT_LIMIT_MS,
): ExperimentRig => {
  const stepsByRunId = new Map<RunId, RememberedStep[]>();
  const rememberedOf = (runId: RunId): RememberedStep[] => stepsByRunId.get(runId) ?? [];
  return {
    executedStepsOf: (runId) => rememberedOf(runId).map(({ step }) => step),
    stepStartSequencesOf: (runId) =>
      rememberedOf(runId).map(({ lastSequenceBeforeStep }) => lastSequenceBeforeStep),
    remember: (runId, step, lastSequenceBeforeStep) => {
      stepsByRunId.set(runId, [...rememberedOf(runId), { step, lastSequenceBeforeStep }]);
    },
    observationWaitLimitMs,
  };
};

// 手順を、いま記録済みの最後の観測番号と一緒に覚える。流し直すときに、その手順より前に確定していた攻撃を読むため
export const rememberStep = (
  { experimentRig, observations }: Pick<WorldBossDependencies, "experimentRig" | "observations">,
  runId: RunId,
  step: ExperimentStep,
): void => {
  const lastSequence = observations.read(runId).at(-1)?.sequence ?? BEFORE_FIRST_SEQUENCE;
  experimentRig.remember(runId, step, lastSequence);
};

type RecordSources = Pick<WorldBossDependencies, "registry" | "observations" | "experimentRig">;

const recordOf = (
  { observations, experimentRig }: RecordSources,
  run: RunRecord["run"],
): RunRecord => ({
  run,
  executedSteps: experimentRig.executedStepsOf(run.runId),
  stepStartSequences: experimentRig.stepStartSequencesOf(run.runId),
  observations: observations.read(run.runId),
});

// 終了した実行の記録も、実行部が覚えているあいだは読める
export const readExperimentRecord = (
  sources: RecordSources,
  runId: RunId,
): ExperimentRecordResponse | UnknownRun => {
  const run = sources.registry.find(runId);
  return run === undefined
    ? { status: "unknownRun", runId }
    : { status: "read", ...recordOf(sources, run) };
};

// 実行部が覚えている実行の記録を、開始した順に返す。終了した実行も含む
export const listRunRecords = (sources: RecordSources): RunRecordsResponse => ({
  status: "read",
  records: sources.registry.list().map((run) => recordOf(sources, run)),
});
