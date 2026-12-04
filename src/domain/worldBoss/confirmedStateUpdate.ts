import type { AttackResult, BossState } from "./bossState.ts";

type Confirmation = { result: AttackResult; newlyConfirmed: boolean };

// 確定状態を変えた確定だけが、通知する更新（HP、バージョン、勝者）を持つ。
// 討伐後の不成立と、保存済みの結果を返しただけの再送は、確定状態を変えないので null
export const confirmedStateUpdateOf = ({
  result,
  newlyConfirmed,
}: Confirmation): BossState | null => {
  if (!newlyConfirmed || result.outcome !== "hitConfirmed") {
    return null;
  }
  return {
    confirmedHp: result.confirmedHp,
    stateVersion: result.stateVersion,
    lastHit: result.decisive
      ? { winnerPlayerId: result.playerId, decisiveAttackId: result.attackId }
      : null,
  };
};
