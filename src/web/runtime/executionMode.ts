import { browserEngine } from "../../browserAws/engine.ts";
import { z } from "zod";

export const executionModeSchema = z.enum(["local", "browser"]);

export type ExecutionMode = z.infer<typeof executionModeSchema>;

export const EXECUTION_MODE_QUERY_KEY = "mode";

const FALLBACK_EXECUTION_MODE: ExecutionMode = "local";

export const EXECUTION_MODE_LABEL: Record<ExecutionMode, string> = {
  local: "ローカル（Docker の AWS Emulator）",
  browser: `ブラウザ内（${browserEngine}）`,
};

// 実行環境ごとの、AWS を模倣するものの名前。届かないときの案内に使う
export const AWS_LABEL: Record<ExecutionMode, string> = {
  local: "AWS Emulator",
  browser: `ブラウザ内の AWS（${browserEngine}）`,
};

// 静的に配るサイトにはローカル実行部が無いので、ブラウザ内だけを選べる
export const availableExecutionModes = (staticSite: boolean): ExecutionMode[] =>
  staticSite ? ["browser"] : ["local", "browser"];

const availableOf = (value: unknown, available: ExecutionMode[]): ExecutionMode | undefined => {
  const parsed = executionModeSchema.safeParse(value);
  return parsed.success && available.includes(parsed.data) ? parsed.data : undefined;
};

// 画面の URL の指定を、ビルドで決めた既定より優先する。読めない値と選べない値は無かったものとして扱う
export const selectExecutionMode = (
  search: string,
  configuredDefault: string | undefined,
  available: ExecutionMode[] = availableExecutionModes(false),
): ExecutionMode =>
  availableOf(new URLSearchParams(search).get(EXECUTION_MODE_QUERY_KEY), available) ??
  availableOf(configuredDefault, available) ??
  availableOf(FALLBACK_EXECUTION_MODE, available) ??
  "browser";

// 切り替えると、いまの実行環境のものは引き継がない
export const discardedOnLeaving = (mode: ExecutionMode): string[] =>
  mode === "browser"
    ? [
        "描いた構成と、開いていたお題",
        "実行の記録（注文配送の履歴、ボスへの攻撃と観測結果）",
        "ブラウザ内の AWS のキュー・トピック・テーブルと、その中のメッセージや項目",
      ]
    : [
        "描いた構成と、開いていたお題",
        "ローカル実行部の実行の記録とエミュレーターのリソースは消えないが、ブラウザ内では使わない",
      ];
