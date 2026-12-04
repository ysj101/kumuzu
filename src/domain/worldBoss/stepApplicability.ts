import { resolveConfiguration, type ResolvedExecution } from "./configurationResolution.ts";
import type { WorldBossConfigurationSnapshot } from "./configurationSnapshot.ts";
import type { ExperimentStep } from "./experimentProcedure.ts";

export const WORKER_NOT_APPLICABLE_REASON =
  "この実行は、受付が確定結果を待って応答する同期の構成です。集計ワーカーを通らないので、停止と再開は適用できません";

export const NOTIFICATION_HOLD_NOT_APPLICABLE_REASON =
  "この実行は、端末が確定状態を読み直して表示を作る読直しの構成です。通知配送を通らないので、通知の保留と解放は適用できません";

export const REFRESH_NOT_APPLICABLE_REASON =
  "この実行は、通知配送が届けた更新で端末の表示を作る通知の構成です。端末から確定状態を読み直す線が無いので、表示の更新は適用できません";

// 実行に付いた構成の版から解決した実行の形。開始時に検証しているので、undefined は記録が壊れているときだけ
export const executionOfRun = (
  configuration: WorldBossConfigurationSnapshot,
): ResolvedExecution | undefined => {
  const resolution = resolveConfiguration(configuration);
  return resolution.status === "resolved" ? resolution.execution : undefined;
};

// その手順が、この実行の形では適用できない理由。適用できるときは null
export const inapplicableReasonOf = (
  step: ExperimentStep,
  { mode, display }: ResolvedExecution,
): string | null => {
  switch (step.action) {
    case "stopWorker":
    case "resumeWorker":
      return mode === "sync" ? WORKER_NOT_APPLICABLE_REASON : null;
    case "holdNotifications":
    case "releaseNotifications":
      return display.method === "reread" ? NOTIFICATION_HOLD_NOT_APPLICABLE_REASON : null;
    case "refreshTerminals":
      return display.method === "notification" ? REFRESH_NOT_APPLICABLE_REASON : null;
    default:
      return null;
  }
};
