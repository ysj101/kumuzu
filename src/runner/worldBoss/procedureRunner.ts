import type { RunId } from "../../domain/worldBoss/attack.ts";
import { stepProblemsAfter } from "../../domain/worldBoss/executedSteps.ts";
import type {
  ProcedureRunResponse,
  StepReport,
  StepResult,
} from "../../domain/worldBoss/experimentControl.ts";
import type {
  ExperimentProcedure,
  ExperimentStep,
} from "../../domain/worldBoss/experimentProcedure.ts";
import type { UnnumberedObservation } from "../../domain/worldBoss/observationEvent.ts";
import { OBSERVATION_POINT_LABEL } from "../../domain/worldBoss/observationPoint.ts";
import { haltReasonOf } from "../../domain/worldBoss/procedureHalt.ts";
import type { WorldBossRun } from "../../domain/worldBoss/run.ts";
import { runFailureReasonOf } from "../../domain/worldBoss/runFailureReason.ts";
import {
  armHold,
  pressAttack,
  refusalOf,
  releaseAttacks,
  resendDecisiveAttack,
  type RunRefusal,
} from "./holdGate.ts";
import { readRunState, type WorldBossDependencies } from "./runManager.ts";
import { resumeTallyWorker, stopTallyWorker } from "./workerControl.ts";

type AwaitObservationStep = Extract<ExperimentStep, { action: "awaitObservation" }>;

const TERMINAL_REFRESH_NOT_APPLICABLE =
  "端末表示の更新は、端末表示を扱う部分ができるまで何も行いません";

const stateReadObservation = (
  outcome: Extract<UnnumberedObservation, { point: "confirmedStateRead" }>["outcome"],
): UnnumberedObservation => ({
  point: "confirmedStateRead",
  source: outcome.status === "observed" ? "database" : "experimentRig",
  attackId: null,
  terminalPlayerId: null,
  outcome,
});

// 確定状態を保存先から読み、読めたことも読めなかったことも観測記録に残す
export const observeConfirmedState = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
): Promise<StepResult | RunRefusal> => {
  const step: ExperimentStep = { action: "observe" };
  const refusal = refusalOf(dependencies, runId, step);
  if (refusal !== undefined) {
    return refusal;
  }
  dependencies.experimentRig.remember(runId, step);
  const read = await readRunState(dependencies, runId);
  if (read.status === "unknownRun" || read.status === "runEnded") {
    return read;
  }
  const { observations } = dependencies;
  if (read.status !== "read") {
    const reason = runFailureReasonOf(read);
    observations.record(runId, stateReadObservation({ status: "failed", reason }));
    return read;
  }
  const { confirmed } = read;
  observations.record(runId, stateReadObservation({ status: "observed", response: confirmed }));
  return { status: "confirmedStateRead", confirmed };
};

const awaitedDescriptionOf = (runId: RunId, { attackId, point }: AwaitObservationStep): string =>
  `実行 ${runId} の攻撃 ${attackId} の観測「${OBSERVATION_POINT_LABEL[point]}」`;

// 固定の時間は待たず、観測が記録されたら進む。上限まで現れなければ時間切れとして返す
export const awaitObservation = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
  step: AwaitObservationStep,
): Promise<StepResult | RunRefusal> => {
  const refusal = refusalOf(dependencies, runId, step);
  if (refusal !== undefined) {
    return refusal;
  }
  const { observations, experimentRig } = dependencies;
  experimentRig.remember(runId, step);
  const limitMs = experimentRig.observationWaitLimitMs;
  const event = await observations.whenRecorded(
    runId,
    (recorded) => recorded.point === step.point && recorded.attackId === step.attackId,
    limitMs,
  );
  const awaited = awaitedDescriptionOf(runId, step);
  if (event === undefined) {
    const reason = `${awaited}が、上限の ${limitMs} ミリ秒を待っても記録されませんでした`;
    return { status: "awaitTimedOut", reason };
  }
  return event.outcome.status === "observed"
    ? { status: "observationRecorded", sequence: event.sequence }
    : { status: "failed", reason: `${awaited}は失敗でした: ${event.outcome.reason}` };
};

const skipTerminalRefresh = (
  dependencies: WorldBossDependencies,
  runId: RunId,
): StepResult | RunRefusal => {
  const step: ExperimentStep = { action: "refreshTerminals" };
  const refusal = refusalOf(dependencies, runId, step);
  if (refusal !== undefined) {
    return refusal;
  }
  dependencies.experimentRig.remember(runId, step);
  return { status: "notApplicable", reason: TERMINAL_REFRESH_NOT_APPLICABLE };
};

const executeStep = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
  step: ExperimentStep,
): Promise<StepResult | RunRefusal> => {
  switch (step.action) {
    case "hold":
      return armHold(dependencies, runId, step);
    case "press":
      return pressAttack(dependencies, runId, step);
    case "release":
      return releaseAttacks(dependencies, runId, [step.attackId]);
    case "releaseTogether":
      return releaseAttacks(dependencies, runId, step.attackIds);
    case "awaitObservation":
      return awaitObservation(dependencies, runId, step);
    case "resendDecisive":
      return resendDecisiveAttack(dependencies, runId);
    case "refreshTerminals":
      return skipTerminalRefresh(dependencies, runId);
    case "observe":
      return observeConfirmedState(dependencies, runId);
    case "stopWorker":
      return stopTallyWorker(dependencies, runId);
    case "resumeWorker":
      return resumeTallyWorker(dependencies, runId);
  }
};

const reportOf = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
  step: ExperimentStep,
): Promise<StepReport> => {
  const result = await executeStep(dependencies, runId, step);
  return result.status === "unknownRun" || result.status === "runEnded"
    ? { step, result: { status: "failed", reason: `実行 ${runId} は進行中ではありません` } }
    : { step, result };
};

const runSteps = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
  steps: ExperimentStep[],
  earlierReports: StepReport[],
): Promise<ProcedureRunResponse> => {
  const [step, ...laterSteps] = steps;
  if (step === undefined) {
    return { status: "completed", reports: earlierReports };
  }
  const report = await reportOf(dependencies, runId, step);
  const reports = [...earlierReports, report];
  const reason = haltReasonOf(report);
  return reason === null
    ? runSteps(dependencies, runId, laterSteps, reports)
    : { status: "stopped", reports, reason };
};

const procedureProblemsFor = (
  run: WorldBossRun,
  executedSteps: ExperimentStep[],
  { initialHp, steps }: ExperimentProcedure,
): string[] => [
  ...(initialHp === run.initialHp
    ? []
    : [`手順の初期HP ${initialHp} が、実行 ${run.runId} の初期HP ${run.initialHp} と違います`]),
  ...stepProblemsAfter(executedSteps, steps),
];

// 手順を順に実行し、進めなくなった手順で止まる。規則に反する手順は一つも実行せずに拒否する
export const runProcedure = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
  procedure: ExperimentProcedure,
): Promise<ProcedureRunResponse | RunRefusal> => {
  const run = dependencies.registry.find(runId);
  if (run === undefined) {
    return { status: "unknownRun", runId };
  }
  if (run.endedAt !== null) {
    return { status: "runEnded", run };
  }
  const executedSteps = dependencies.experimentRig.executedStepsOf(runId);
  const problems = procedureProblemsFor(run, executedSteps, procedure);
  return problems.length > 0
    ? { status: "refused", problems }
    : runSteps(dependencies, runId, procedure.steps, []);
};
