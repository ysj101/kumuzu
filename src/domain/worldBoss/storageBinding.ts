import type { RunId } from "./attack.ts";
import type { ResolvedExecution } from "./configurationResolution.ts";

// 確定状態を置く教材の固定のテーブル。実行ごとの項目は実行ID で分かれる
export const WORLD_BOSS_TABLE_NAME = "kumuzu-world-boss";

// 図上の DynamoDB テーブルが、ローカルのどのリソースのどの範囲に対応するか
export type StorageBinding = { tableNodeId: string; tableName: string; runId: RunId };

export const storageBindingOf = (execution: ResolvedExecution, runId: RunId): StorageBinding => ({
  tableNodeId: execution.tableNodeId,
  tableName: WORLD_BOSS_TABLE_NAME,
  runId,
});
