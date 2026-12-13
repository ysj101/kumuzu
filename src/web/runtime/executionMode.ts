import { z } from "zod";

export const executionModeSchema = z.enum(["local", "browser"]);

export type ExecutionMode = z.infer<typeof executionModeSchema>;

export const EXECUTION_MODE_QUERY_KEY = "mode";

const FALLBACK_EXECUTION_MODE: ExecutionMode = "local";

export const EXECUTION_MODE_LABEL: Record<ExecutionMode, string> = {
  local: "ローカル（Docker の AWS Emulator）",
  browser: "ブラウザ内（Moto）",
};

// 画面の URL の指定を、ビルドで決めた既定より優先する。読めない値は無かったものとして扱う
export const selectExecutionMode = (
  search: string,
  configuredDefault: string | undefined,
): ExecutionMode => {
  const requested = executionModeSchema.safeParse(
    new URLSearchParams(search).get(EXECUTION_MODE_QUERY_KEY),
  );
  if (requested.success) {
    return requested.data;
  }
  const configured = executionModeSchema.safeParse(configuredDefault);
  return configured.success ? configured.data : FALLBACK_EXECUTION_MODE;
};
