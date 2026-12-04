import type { RunId } from "../../domain/worldBoss/attack.ts";
import type {
  WorkerControlResponse,
  WorkerStatusResponse,
} from "../../domain/worldBoss/experimentControl.ts";
import type { ExperimentStep } from "../../domain/worldBoss/experimentProcedure.ts";
import type { UnnumberedObservation } from "../../domain/worldBoss/observationEvent.ts";
import { WORKER_NOT_APPLICABLE_REASON } from "../../domain/worldBoss/stepApplicability.ts";
import { rememberStep } from "./experimentRig.ts";
import { refusalOf, type RunRefusal } from "./holdGate.ts";
import type { WorldBossDependencies } from "./runManager.ts";

const STOP_STEP: ExperimentStep = { action: "stopWorker" };
const RESUME_STEP: ExperimentStep = { action: "resumeWorker" };

const NOT_APPLICABLE: { status: "notApplicable"; reason: string } = {
  status: "notApplicable",
  reason: WORKER_NOT_APPLICABLE_REASON,
};

const rigObservation = (point: "workerStopped" | "workerResumed"): UnnumberedObservation => ({
  point,
  source: "experimentRig",
  attackId: null,
  terminalPlayerId: null,
  outcome: { status: "observed", response: null },
});

// 手順としては覚える（別の構成に流し直せるように）。集計ワーカーの無い実行では、状態も観測も変えない
const rememberedIfApplicable = (
  dependencies: WorldBossDependencies,
  runId: RunId,
  step: ExperimentStep,
): WorkerControlResponse | RunRefusal | undefined => {
  const refusal = refusalOf(dependencies, runId, step);
  if (refusal !== undefined) {
    return refusal;
  }
  rememberStep(dependencies, runId, step);
  return dependencies.asyncPath.workerStatusOf(runId) === undefined ? NOT_APPLICABLE : undefined;
};

// 戻ったあとは、再開するまで集計ワーカーはキューを受信しない
export const stopTallyWorker = async (
  dependencies: WorldBossDependencies,
  runId: RunId,
): Promise<WorkerControlResponse | RunRefusal> => {
  const settled = rememberedIfApplicable(dependencies, runId, STOP_STEP);
  if (settled !== undefined) {
    return settled;
  }
  await dependencies.asyncPath.stopWorker(runId);
  dependencies.observations.record(runId, rigObservation("workerStopped"));
  return { status: "workerStopped" };
};

export const resumeTallyWorker = (
  dependencies: WorldBossDependencies,
  runId: RunId,
): WorkerControlResponse | RunRefusal => {
  const settled = rememberedIfApplicable(dependencies, runId, RESUME_STEP);
  if (settled !== undefined) {
    return settled;
  }
  dependencies.observations.record(runId, rigObservation("workerResumed"));
  dependencies.asyncPath.resumeWorker(runId);
  return { status: "workerResumed" };
};

export const readTallyWorkerStatus = (
  { registry, asyncPath }: Pick<WorldBossDependencies, "registry" | "asyncPath">,
  runId: RunId,
): WorkerStatusResponse | RunRefusal => {
  const run = registry.find(runId);
  if (run === undefined) {
    return { status: "unknownRun", runId };
  }
  if (run.endedAt !== null) {
    return { status: "runEnded", run };
  }
  const status = asyncPath.workerStatusOf(runId);
  return status === undefined ? NOT_APPLICABLE : { status: "read", ...status };
};
