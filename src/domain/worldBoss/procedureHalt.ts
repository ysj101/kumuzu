import type { ProcedureRunResponse, ReleasedDelivery, StepReport } from "./experimentControl.ts";
import { EXPERIMENT_ACTION_LABEL } from "./experimentProcedure.ts";
import { runFailureReasonOf } from "./runFailureReason.ts";

const deliveryFailuresOf = ({ attackId, response }: ReleasedDelivery): string[] =>
  response.status === "confirmed" || response.status === "accepted"
    ? []
    : [`攻撃 ${attackId} を受付に届けられませんでした: ${runFailureReasonOf(response)}`];

const failureOf = ({ result }: StepReport): string | null => {
  switch (result.status) {
    case "refused":
      return result.problems.join("、");
    case "awaitTimedOut":
      return result.reason;
    case "emulatorUnreachable":
    case "failed":
      return runFailureReasonOf(result);
    case "released":
      return result.deliveries.flatMap(deliveryFailuresOf).at(0) ?? null;
    default:
      return null;
  }
};

// その手順から先へ進めない理由。進めるときは null
export const haltReasonOf = (report: StepReport): string | null => {
  const failure = failureOf(report);
  return failure === null
    ? null
    : `手順「${EXPERIMENT_ACTION_LABEL[report.step.action]}」で止まりました: ${failure}`;
};

// 手順を流した結果が、最後まで流れなかった理由。最後まで流れていれば null
export const haltReasonOfRun = (outcome: ProcedureRunResponse): string | null => {
  switch (outcome.status) {
    case "completed":
      return null;
    case "stopped":
      return outcome.reason;
    case "refused":
      return `手順を一つも実行しませんでした: ${outcome.problems.join("、")}`;
  }
};
