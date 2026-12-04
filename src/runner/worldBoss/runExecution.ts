import type { RunId } from "../../domain/worldBoss/attack.ts";
import type { ResolvedExecution } from "../../domain/worldBoss/configurationResolution.ts";
import type { ExperimentStep } from "../../domain/worldBoss/experimentProcedure.ts";
import { executionOfRun, inapplicableReasonOf } from "../../domain/worldBoss/stepApplicability.ts";
import type { WorldBossDependencies } from "./runManager.ts";

type RunLookup = Pick<WorldBossDependencies, "registry">;

// その実行に付いた構成の版から解決した実行の形。知らない実行なら undefined
export const executionFor = (
  { registry }: RunLookup,
  runId: RunId,
): ResolvedExecution | undefined => {
  const run = registry.find(runId);
  return run === undefined ? undefined : executionOfRun(run.configuration);
};

export const usesNotification = (dependencies: RunLookup, runId: RunId): boolean =>
  executionFor(dependencies, runId)?.display.method === "notification";

// その手順が、この実行の構成では適用できない理由。適用できるときは null
export const inapplicableReasonFor = (
  dependencies: RunLookup,
  runId: RunId,
  step: ExperimentStep,
): string | null => {
  const execution = executionFor(dependencies, runId);
  return execution === undefined ? null : inapplicableReasonOf(step, execution);
};
