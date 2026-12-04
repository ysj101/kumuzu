import type { Attack } from "../../domain/worldBoss/attack.ts";
import { judgeAttack } from "../../domain/worldBoss/attackJudgement.ts";
import type { AttackResult } from "../../domain/worldBoss/bossState.ts";
import type { WorldBossStore } from "./worldBossStore.ts";

export const VERDICT_ATTEMPT_LIMIT = 8;
const FIRST_ATTEMPT = 1;

// newlyConfirmed が false のときは、保存済みの結果を読んだだけで、何も確定していない
export type ConfirmedAttack = { result: AttackResult; newlyConfirmed: boolean };

type AttackStore = Pick<WorldBossStore, "readBoss" | "readAttackResult" | "commitVerdict">;

const storedDecisiveResult = async (store: AttackStore, attack: Attack): Promise<AttackResult> => {
  const result = await store.readAttackResult(attack.runId, attack.attackId);
  if (result === undefined) {
    throw new Error(`実行 ${attack.runId} の決定打 ${attack.attackId} の結果が保存先にありません`);
  }
  return result;
};

// 戻り値が undefined のときは、判定のあとでボスが変わっていて、何も確定していない
const judgeAndCommitOnce = async (
  store: AttackStore,
  attack: Attack,
): Promise<ConfirmedAttack | undefined> => {
  const boss = await store.readBoss(attack.runId);
  if (boss === undefined) {
    throw new Error(`実行 ${attack.runId} のボス状態が保存先にありません`);
  }
  const judgement = judgeAttack(boss, attack);
  if (judgement.outcome === "decisiveAlreadyConfirmed") {
    return { result: await storedDecisiveResult(store, attack), newlyConfirmed: false };
  }
  const commit = await store.commitVerdict(attack.runId, judgement);
  if (commit.status === "bossChanged") {
    return undefined;
  }
  return commit.status === "committed"
    ? { result: judgement.result, newlyConfirmed: true }
    : { result: commit.result, newlyConfirmed: false };
};

// 攻撃一回を確定する。受付からもワーカーからも、同じ攻撃ID で何度呼んでも確定は一度だけ
export const confirmAttack = async (
  store: AttackStore,
  attack: Attack,
  attemptNumber = FIRST_ATTEMPT,
): Promise<ConfirmedAttack> => {
  const confirmed = await judgeAndCommitOnce(store, attack);
  if (confirmed !== undefined) {
    return confirmed;
  }
  if (attemptNumber >= VERDICT_ATTEMPT_LIMIT) {
    throw new Error(
      `実行 ${attack.runId} の攻撃 ${attack.attackId} は、再判定を上限まで繰り返してもボスの状態が変わり続けたため、確定できません`,
    );
  }
  return confirmAttack(store, attack, attemptNumber + 1);
};
