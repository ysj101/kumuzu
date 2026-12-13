import { activeRuntime } from "./runtime/activeRuntime.ts";
import type { ExecutionEnvironment, Recovery } from "./runtime/executionEnvironment.ts";

const RecoveryAction = ({ recovery }: { recovery: Recovery }) =>
  recovery.kind === "command" ? (
    <code>{recovery.command}</code>
  ) : (
    <button type="button" onClick={() => activeRuntime().retry()}>
      再試行
    </button>
  );

export const EnvironmentNotice = ({ environment }: { environment: ExecutionEnvironment }) => {
  if (environment.state === "preparing") {
    return (
      <div className="environment-notice preparing" role="status">
        <span>ブラウザ内の実行環境を準備中です（{environment.stage}）。</span>
      </div>
    );
  }
  if (environment.state === "unavailable") {
    return (
      <div className="environment-notice" role="alert">
        <span>{environment.reason}</span>
        <RecoveryAction recovery={environment.recovery} />
      </div>
    );
  }
  return null;
};
