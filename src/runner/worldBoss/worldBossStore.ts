import type { AttackId, RunId } from "../../domain/worldBoss/attack.ts";
import type { AttackVerdict } from "../../domain/worldBoss/attackJudgement.ts";
import type {
  AttackResult,
  BossState,
  ConfirmedSnapshot,
} from "../../domain/worldBoss/bossState.ts";

// alreadyRecorded は同じ攻撃ID の結果が保存済み（再送）。bossChanged は判定のあとでボスが変わった（競合）
export type VerdictCommit =
  | { status: "committed" }
  | { status: "alreadyRecorded"; result: AttackResult }
  | { status: "bossChanged" };

// 「最後の一撃は誰のもの？」の保存先。項目は実行ID で分かれ、ある実行への操作は別の実行に現れない
export type WorldBossStore = {
  // 繰り返し呼べる。戻ったあとは読み書きできる
  ensureTable: () => Promise<void>;
  // 同じ実行ID の状態が既にあれば失敗し、既存の状態を変えない
  initializeBoss: (runId: RunId, initialHp: number) => Promise<void>;
  // 一貫した読み取り。その実行の状態が保存先に無ければ undefined。攻撃結果は確定順
  readConfirmed: (runId: RunId) => Promise<ConfirmedSnapshot | undefined>;
  // 一貫した読み取り。その実行のボスが保存先に無ければ undefined
  readBoss: (runId: RunId) => Promise<BossState | undefined>;
  // 一貫した読み取り。その攻撃の結果が保存されていなければ undefined
  readAttackResult: (runId: RunId, attackId: AttackId) => Promise<AttackResult | undefined>;
  // ボスが判定時の版のままで結果が未保存のときだけ、まとめて確定する。再送と競合が重なれば再送を返す
  commitVerdict: (runId: RunId, verdict: AttackVerdict) => Promise<VerdictCommit>;
  // その実行の項目をすべて消す。状態が無い実行に対しても、テーブルがまだ無くても成功する
  deleteRun: (runId: RunId) => Promise<void>;
};
