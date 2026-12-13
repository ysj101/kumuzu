import type { EmulatorStatus } from "../../domain/emulatorStatus.ts";

// 使えないときに参加者がとれる手当て。手元でコマンドを打つか、画面から起動をやり直すか
export type Recovery = { kind: "command"; command: string } | { kind: "retry" };

export type ExecutionEnvironment =
  | { state: "checking" }
  | { state: "preparing"; stage: string }
  | { state: "ready" }
  | { state: "unavailable"; reason: string; recovery: Recovery };

export const RUNNER_START_COMMAND = "pnpm dev";

export const LOCAL_RUNNER_DOWN: ExecutionEnvironment = {
  state: "unavailable",
  reason: "ローカル実行部に接続できません。起動し直してください。",
  recovery: { kind: "command", command: RUNNER_START_COMMAND },
};

export const environmentOfEmulatorStatus = (status: EmulatorStatus): ExecutionEnvironment =>
  status.reachable
    ? { state: "ready" }
    : {
        state: "unavailable",
        reason: `AWS Emulator に接続できません（${status.reason}）。起動すると、失敗した要素を再試行できます。`,
        recovery: { kind: "command", command: status.retryCommand },
      };
