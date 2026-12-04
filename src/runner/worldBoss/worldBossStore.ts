import type { RunId } from "../../domain/worldBoss/attack.ts";
import type { ConfirmedSnapshot } from "../../domain/worldBoss/bossState.ts";

// 世界ボス戦の保存先。項目は実行ID で分かれ、ある実行への操作は別の実行に現れない
export type WorldBossStore = {
  // 繰り返し呼べる。戻ったあとは読み書きできる
  ensureTable: () => Promise<void>;
  // 同じ実行ID の状態が既にあれば失敗し、既存の状態を変えない
  initializeBoss: (runId: RunId, initialHp: number) => Promise<void>;
  // 一貫した読み取り。その実行の状態が保存先に無ければ undefined
  readConfirmed: (runId: RunId) => Promise<ConfirmedSnapshot | undefined>;
  // その実行の項目をすべて消す。状態が無い実行に対しても成功する
  deleteRun: (runId: RunId) => Promise<void>;
};
