import type { ConfigurationProblem } from "../../domain/worldBoss/configurationResolution.ts";
import type { RunFailure } from "../../domain/worldBoss/run.ts";
import { RUNNER_START_COMMAND } from "../runtime/executionEnvironment.ts";

// 実行できなかった理由。接続断・設定不足・実行失敗を混ぜて見せないために分ける
export type RunTrouble =
  | { category: "disconnected"; message: string; command: string }
  | { category: "misconfigured"; problems: ConfigurationProblem[] }
  | { category: "failed"; message: string };

export const TROUBLE_CATEGORY_LABEL: Record<RunTrouble["category"], string> = {
  disconnected: "接続断",
  misconfigured: "設定不足",
  failed: "実行失敗",
};

export const troubleOfFailure = (failure: RunFailure, awsLabel: string): RunTrouble =>
  failure.status === "emulatorUnreachable"
    ? {
        category: "disconnected",
        message: `${awsLabel} に接続できません（${failure.reason}）`,
        command: failure.retryCommand,
      }
    : { category: "failed", message: failure.reason };

export const troubleOfUnresolved = (problems: ConfigurationProblem[]): RunTrouble => ({
  category: "misconfigured",
  problems,
});

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

// 依頼そのものが通らなかったとき。実行部が応答するかどうかで、接続断と実行失敗を分ける
export const troubleOfRequestError = (
  operation: string,
  error: unknown,
  runnerResponds: boolean,
): RunTrouble =>
  runnerResponds
    ? { category: "failed", message: `${operation}を依頼できませんでした: ${messageOf(error)}` }
    : {
        category: "disconnected",
        message: `ローカル実行部に接続できません（${operation}を依頼できませんでした）`,
        command: RUNNER_START_COMMAND,
      };
