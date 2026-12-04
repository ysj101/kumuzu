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

const ATTACK_QUEUE_NAME_PREFIX = "kumuzu-world-boss-";
const SQS_QUEUE_NAME_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

// 使い回すと、前の実行で消されなかった攻撃が次の実行に再配信されるので、キューは実行ごとに分ける
export const attackQueueNameOf = (runId: RunId): string => `${ATTACK_QUEUE_NAME_PREFIX}${runId}`;

export const isSqsQueueName = (name: string): boolean => SQS_QUEUE_NAME_PATTERN.test(name);

// 図上の SQS キューが、ローカルのどのキューに対応するか
export type QueueBinding = { queueNodeId: string; queueName: string };

// 同期の構成はキューを使わないので undefined
export const queueBindingOf = (
  execution: ResolvedExecution,
  runId: RunId,
): QueueBinding | undefined =>
  execution.mode === "async"
    ? { queueNodeId: execution.queueNodeId, queueName: attackQueueNameOf(runId) }
    : undefined;
