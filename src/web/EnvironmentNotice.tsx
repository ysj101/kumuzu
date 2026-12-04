import type { ExecutionEnvironment } from "./useExecutionEnvironment.ts";

const RUNNER_START_COMMAND = "pnpm dev";

type Notice = { message: string; command: string };

const noticeOf = (environment: ExecutionEnvironment): Notice | undefined => {
  if (environment.state === "emulatorDown") {
    return {
      message: `AWS Emulator に接続できません（${environment.reason}）。起動すると、失敗した要素を再試行できます。`,
      command: environment.retryCommand,
    };
  }
  if (environment.state === "runnerDown") {
    return {
      message: "ローカル実行部に接続できません。起動し直してください。",
      command: RUNNER_START_COMMAND,
    };
  }
  return undefined;
};

export const EnvironmentNotice = ({ environment }: { environment: ExecutionEnvironment }) => {
  const notice = noticeOf(environment);
  if (notice === undefined) {
    return null;
  }
  return (
    <div className="environment-notice" role="alert">
      <span>{notice.message}</span>
      <code>{notice.command}</code>
    </div>
  );
};
